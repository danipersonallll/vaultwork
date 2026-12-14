// VaultWork v6: real wallet as escrow client + dispute evidence anchoring.
//
// Wallet-as-client: the connected Freighter wallet IS the client. The
// server builds ONE atomic transaction that creates the escrow account,
// locks it down (2-of-3 signers, master weight 0) and funds it, then
// pre-signs with the fresh escrow master key (which has weight 0 after
// this tx, so the key is worthless afterwards and is discarded). The
// wallet adds the client signature on-device and the signed XDR is
// submitted via POST /api/tx/submit. The client's secret never leaves
// the wallet; no demo client account is involved. Release/refund then
// co-sign the same way: wallet (client) + freelancer/arbiter.
//
// Evidence anchoring: a delivery/dispute evidence string is hashed
// (SHA-256 over escrowId|evidence) and the hash is written on-chain as
// a manageData entry on the anchoring party's account. Anyone can
// recompute the hash from the evidence and compare — the evidence
// itself never goes on-chain, only its fingerprint, timestamped by
// the ledger. GET /api/evidence/:account reads it back.

import { createHash } from "node:crypto";
import { Keypair, Networks, Operation, Transaction } from "@stellar/stellar-sdk";
import { describeAsset, resolveAsset } from "./assets.js";
import {
  FRIENDBOT, buildTxXdr, fetchRetry, getBalances, horizonGet,
  publicKey, secretKeypair, submitTx, validateAmount,
} from "./escrow.js";
import { escrowReserveXlm, validateParties } from "./multisig.js";

/**
 * Build the atomic wallet-client escrow transaction.
 * Returns { xdr, escrowAccount, parties, amount, asset, rule,
 *           signaturesNeeded } — xdr is pre-signed by the escrow
 * master key only; the client wallet must co-sign before submit.
 */
export async function buildWalletEscrowTx({
  client, freelancer, arbiter, amount, asset: assetSpec, horizonUrl,
}) {
  client = publicKey(client, "client");
  amount = validateAmount(amount);
  validateParties({ client, freelancer, arbiter });
  const asset = resolveAsset(assetSpec);

  // Preflight: name the real problem before the wallet pops a signing
  // prompt for a transaction that cannot land.
  const balances = await getBalances(client, horizonUrl);
  if (!balances) {
    throw new Error("Client wallet account not found on testnet — fund it first (POST /api/wallet/fund)");
  }
  const reserve = escrowReserveXlm(asset);
  const xlmBal = Number(balances.find((b) => b.code === "XLM")?.balance ?? 0);
  const xlmNeeded = Number(reserve) + 0.01 + (asset.isNative() ? Number(amount) : 0);
  if (xlmBal < xlmNeeded) {
    throw new Error(`Wallet XLM balance ${xlmBal} too low: need ~${xlmNeeded} (escrow + reserve + fees) — fund it first (POST /api/wallet/fund)`);
  }
  if (!asset.isNative()) {
    const held = balances.find(
      (b) => b.code === asset.getCode() && b.issuer === asset.getIssuer());
    if (!held) {
      throw new Error(`Wallet has no trustline for ${asset.getCode()} — add one first (POST /api/tx/trustline/build, sign, submit)`);
    }
    if (Number(held.balance) < Number(amount)) {
      throw new Error(`Wallet ${asset.getCode()} balance ${held.balance} below escrow amount ${amount}`);
    }
  }
  const clientAcct = await horizonGet(`/accounts/${client}`, horizonUrl);

  const escrowKp = Keypair.random();
  const escrowAccount = escrowKp.publicKey();
  const startingBalance = asset.isNative()
    ? String(Number(amount) + Number(reserve))
    : reserve;
  const ops = [
    Operation.createAccount({ destination: escrowAccount, startingBalance }),
  ];
  if (!asset.isNative()) {
    ops.push(Operation.changeTrust({ asset, source: escrowAccount }));
  }
  ops.push(
    Operation.setOptions({
      signer: { ed25519PublicKey: client, weight: 1 }, source: escrowAccount,
    }),
    Operation.setOptions({
      signer: { ed25519PublicKey: freelancer, weight: 1 }, source: escrowAccount,
    }),
    Operation.setOptions({
      signer: { ed25519PublicKey: arbiter, weight: 1 }, source: escrowAccount,
    }),
    Operation.setOptions({
      masterWeight: 0, lowThreshold: 2, medThreshold: 2, highThreshold: 2,
      source: escrowAccount,
    }),
  );
  if (!asset.isNative()) {
    ops.push(Operation.payment({ destination: escrowAccount, asset, amount: String(amount) }));
  }
  const unsigned = buildTxXdr({
    source: client, sequence: clientAcct.sequence, operations: ops,
    memo: "VaultWork escrow",
  });
  const tx = new Transaction(unsigned, Networks.TESTNET);
  tx.sign(escrowKp); // escrow master pre-signature; key discarded after
  return {
    xdr: tx.toXDR(),
    networkPassphrase: Networks.TESTNET,
    escrowAccount,
    amount: String(amount),
    asset: describeAsset(asset),
    parties: { client, freelancer, arbiter },
    rule: "2-of-3: client+freelancer release, either party+arbiter settles a dispute",
    signaturesNeeded: ["client wallet (Freighter)"],
    note: "Atomic create+lockdown+fund in one transaction, pre-signed by the escrow master key (weight 0 after this tx). Sign with the client wallet, then POST /api/tx/submit.",
  };
}

/** Build an unsigned trustline XDR for a wallet (USDC onboarding). */
export async function buildTrustlineTxXdr({ source, asset: assetSpec, horizonUrl }) {
  source = publicKey(source, "source");
  const asset = resolveAsset(assetSpec);
  if (asset.isNative()) throw new Error("XLM needs no trustline");
  const acct = await horizonGet(`/accounts/${source}`, horizonUrl);
  if (!acct) throw new Error(`Account ${source} not found on testnet (fund it first)`);
  return {
    xdr: buildTxXdr({
      source, sequence: acct.sequence,
      operations: Operation.changeTrust({ asset }),
      memo: "VaultWork trustline",
    }),
    networkPassphrase: Networks.TESTNET,
    source,
    asset: describeAsset(asset),
  };
}

/** Friendbot-fund a wallet address (testnet onboarding). Idempotent-ish. */
export async function fundWallet({ publicKey: pk }) {
  pk = publicKey(pk, "publicKey");
  const existing = await getBalances(pk).catch(() => null);
  if (existing) {
    const xlm = existing.find((b) => b.code === "XLM")?.balance ?? "0";
    if (Number(xlm) >= 100) return { publicKey: pk, funded: false, balanceXLM: xlm, note: "Already funded" };
  }
  const res = await fetchRetry(`${FRIENDBOT}/?addr=${encodeURIComponent(pk)}`);
  if (!res.ok) throw new Error(`Friendbot funding failed: HTTP ${res.status}`);
  const balances = await getBalances(pk).catch(() => null);
  return {
    publicKey: pk, funded: true,
    balanceXLM: balances?.find((b) => b.code === "XLM")?.balance ?? null,
  };
}

// --- Dispute / delivery evidence anchoring -----------------------------

export const EVIDENCE_KEY = "vw-evidence";

/** SHA-256 fingerprint of evidence bound to one escrow. Pure. */
export function evidenceHash({ escrowId, evidence }) {
  if (typeof escrowId !== "string" || !escrowId.trim() || escrowId.length > 128) {
    throw new Error("escrowId must be a non-empty string (max 128 chars)");
  }
  if (typeof evidence !== "string" || !evidence.trim() || evidence.length > 2000) {
    throw new Error("evidence must be a non-empty string (max 2000 chars)");
  }
  return createHash("sha256").update(`${escrowId.trim()}|${evidence}`).digest("hex");
}

/** Build an unsigned evidence-anchor XDR for wallet signing. */
export async function buildEvidenceTxXdr({ source, escrowId, evidence, horizonUrl }) {
  source = publicKey(source, "source");
  const hash = evidenceHash({ escrowId, evidence });
  const acct = await horizonGet(`/accounts/${source}`, horizonUrl);
  if (!acct) throw new Error(`Account ${source} not found on testnet (fund it first)`);
  return {
    xdr: buildTxXdr({
      source, sequence: acct.sequence,
      operations: Operation.manageData({ name: EVIDENCE_KEY, value: hash }),
      memo: "VaultWork evidence",
    }),
    networkPassphrase: Networks.TESTNET,
    source, escrowId: escrowId.trim(), evidenceHash: hash,
  };
}

/** Anchor evidence with a demo/agent secret (testnet scripts). */
export async function anchorEvidence({ secret, escrowId, evidence, horizonUrl }) {
  const kp = secretKeypair(secret);
  const hash = evidenceHash({ escrowId, evidence });
  const result = await submitTx({
    source: kp,
    operations: Operation.manageData({ name: EVIDENCE_KEY, value: hash }),
    signers: [kp],
    memo: "VaultWork evidence",
    horizonUrl,
  });
  return { txHash: result.hash, anchoredBy: kp.publicKey(), escrowId: escrowId.trim(), evidenceHash: hash };
}

/** Read the anchored evidence hash back from an account's data entries. */
export async function getAnchoredEvidence(account, horizonUrl) {
  account = publicKey(account, "account");
  const acct = await horizonGet(`/accounts/${encodeURIComponent(account)}`, horizonUrl);
  if (!acct) return null;
  const raw = acct.data?.[EVIDENCE_KEY];
  return {
    account,
    evidenceHash: raw ? Buffer.from(raw, "base64").toString("utf8") : null,
    key: EVIDENCE_KEY,
  };
}
