// VaultWork "approval mode": 2-of-3 multisig escrow account.
//
// Why this exists: claimable-balance predicates are time-only, so v1
// (time-lock mode) cannot release early when the client approves delivery.
// A multisig escrow account fixes that with pure Stellar primitives —
// no smart contract needed:
//
//   * A fresh escrow account E holds the money. Its master key weight is
//     set to 0, so E itself can never move funds alone.
//   * Three signers, weight 1 each: client, freelancer, arbiter.
//     All thresholds (low/medium/high) = 2, so ANY payment out of E
//     needs two of the three signatures:
//       - client + freelancer  -> early release on approval (happy path)
//       - freelancer + arbiter -> freelancer wins a dispute
//       - client + arbiter     -> refund wins a dispute
//     Nobody can take the money alone; the ledger rejects 1-signature
//     payments with tx_bad_auth (proven in the smoke run).
//   * Milestones: release in partial payments, each independently
//     2-of-3 approved (see splitMilestones in assets.js).
//
// Honest trade-offs vs a Soroban contract: the arbiter is a real trusted
// party for disputes, and ~1-2 XLM stays locked as account reserve.
// What you get in return: it runs today, on testnet and mainnet alike,
// with zero contract deployment risk.

import { Keypair, Networks, Operation } from "@stellar/stellar-sdk";
import { describeAsset, resolveAsset } from "./assets.js";
import { buildTxXdr, getBalances, horizonGet, publicKey, secretKeypair, submitTx, validateAmount } from "./escrow.js";

/** Validate the three parties. Pure, unit-tested. */
export function validateParties({ client, freelancer, arbiter }) {
  for (const [name, key] of Object.entries({ client, freelancer, arbiter })) {
    try {
      Keypair.fromPublicKey(key);
    } catch {
      throw new Error(`Invalid ${name} public key`);
    }
  }
  if (new Set([client, freelancer, arbiter]).size !== 3) {
    throw new Error("Client, freelancer and arbiter must be three different accounts");
  }
  return { client, freelancer, arbiter };
}

/** Reserve the escrow account needs beyond the escrowed amount (XLM). */
export function escrowReserveXlm(asset) {
  // Minimum balance = 0.5 XLM x (account + 3 signers [+ trustline]).
  // Add 0.5 buffer: release fees are paid from the escrow account, and
  // the final milestone must not dip below the minimum balance.
  return asset.isNative() ? "3" : "3.5";
}

/**
 * Create + fund + lock down a multisig escrow account.
 * Client pays: escrow amount (if XLM) + reserve. For a USD asset the
 * client first needs the asset; it is transferred in after setup.
 * Returns { escrowAccount, createTx, setupTx, fundTx }. On partial
 * failure the error carries escrowAccount + stage for recovery.
 */
export async function createMultisigEscrow({
  clientSecret,
  freelancer,
  arbiter,
  amount,
  asset: assetSpec,
  horizonUrl,
}) {
  const clientKp = secretKeypair(clientSecret, "clientSecret");
  amount = validateAmount(amount);
  validateParties({ client: clientKp.publicKey(), freelancer, arbiter });
  const asset = resolveAsset(assetSpec);
  // Preflight BEFORE creating anything: a failed setup/fund step would
  // otherwise strand the reserve in an account nobody can recover.
  const reserveNum = Number(escrowReserveXlm(asset));
  const clientBalances = await getBalances(clientKp.publicKey(), horizonUrl);
  if (!clientBalances) throw new Error("Client account not found on testnet (fund it first)");
  const xlmBal = Number(clientBalances.find((b) => b.code === "XLM")?.balance ?? 0);
  const xlmNeeded = reserveNum + 0.01 + (asset.isNative() ? Number(amount) : 0);
  if (xlmBal < xlmNeeded) {
    throw new Error(`Client XLM balance ${xlmBal} too low: need ~${xlmNeeded} (escrow + reserve + fees)`);
  }
  if (!asset.isNative()) {
    const issuerAcct = await horizonGet(`/accounts/${asset.getIssuer()}`, horizonUrl);
    if (!issuerAcct) throw new Error(`Asset issuer ${asset.getIssuer()} not found on testnet`);
    const held = clientBalances.find(
      (b) => b.code === asset.getCode() && b.issuer === asset.getIssuer());
    if (!held) throw new Error(`Client has no trustline for ${asset.getCode()} — add one first (POST /api/faucet/usdc)`);
    if (Number(held.balance) < Number(amount)) {
      throw new Error(`Client ${asset.getCode()} balance ${held.balance} below escrow amount ${amount}`);
    }
  }
  const escrowKp = Keypair.random();
  const reserve = escrowReserveXlm(asset);
  const startingBalance = asset.isNative()
    ? String(Number(amount) + Number(reserve))
    : reserve;

  // 1. Client creates the escrow account. Any failure after this point
  // reports the escrow account so funds are never silently stranded.
  let stage = "create";
  try {
  const create = await submitTx({
    source: clientKp,
    operations: Operation.createAccount({
      destination: escrowKp.publicKey(),
      startingBalance,
    }),
    signers: [clientKp],
    horizonUrl,
  });

  // 2. Escrow account locks itself down: trustline (USD), three signers
  //    weight 1, thresholds 2, master weight 0. One transaction, signed
  //    by the master key while it still has weight.
  const setupOps = [];
  if (!asset.isNative()) setupOps.push(Operation.changeTrust({ asset }));
  setupOps.push(
    Operation.setOptions({
      signer: { ed25519PublicKey: clientKp.publicKey(), weight: 1 },
    }),
    Operation.setOptions({
      signer: { ed25519PublicKey: freelancer, weight: 1 },
    }),
    Operation.setOptions({
      signer: { ed25519PublicKey: arbiter, weight: 1 },
    }),
    Operation.setOptions({
      masterWeight: 0,
      lowThreshold: 2,
      medThreshold: 2,
      highThreshold: 2,
    }),
  );
  stage = "setup";
  const setup = await submitTx({
    source: escrowKp,
    operations: setupOps,
    signers: [escrowKp],
    horizonUrl,
  });

  // 3. For USD assets, client transfers the escrow amount in.
  let fundTx = null;
  if (!asset.isNative()) {
    stage = "fund";
    const fund = await submitTx({
      source: clientKp,
      operations: Operation.payment({
        destination: escrowKp.publicKey(),
        asset,
        amount: String(amount),
      }),
      signers: [clientKp],
      horizonUrl,
    });
    fundTx = fund.hash;
  }

  return {
    escrowAccount: escrowKp.publicKey(),
    createTx: create.hash,
    setupTx: setup.hash,
    fundTx,
    amount: String(amount),
    asset: describeAsset(asset),
    parties: { client: clientKp.publicKey(), freelancer, arbiter },
    rule: "2-of-3: client+freelancer release, either party+arbiter settles a dispute",
  };
  } catch (e) {
    e.escrowAccount = escrowKp.publicKey();
    e.stage = stage;
    e.message += ` (escrow account ${escrowKp.publicKey()} may hold funds; failed at stage: ${stage})`;
    throw e;
  }
}

/**
 * Release (or refund) `amount` from a multisig escrow to `destination`.
 * Needs two signer secrets out of {client, freelancer, arbiter}.
 * Partial amounts = milestones. One signature is rejected by the ledger.
 */
export async function releaseMultisig({
  escrowAccount,
  signerSecrets,
  destination,
  amount,
  asset: assetSpec,
  horizonUrl,
}) {
  amount = validateAmount(amount);
  escrowAccount = publicKey(escrowAccount, "escrowAccount");
  destination = publicKey(destination, "destination");
  if (!Array.isArray(signerSecrets) || signerSecrets.length === 0) {
    throw new Error("signerSecrets must be a non-empty array (2 needed)");
  }
  const signers = signerSecrets.map((s, i) => secretKeypair(s, `signerSecrets[${i}]`));
  if (new Set(signers.map((k) => k.publicKey())).size !== signers.length) {
    throw new Error("signerSecrets contains duplicates — 2 different signers are needed");
  }
  const asset = resolveAsset(assetSpec);
  if (!asset.isNative()) {
    // A payment to an account without a trustline fails op_no_trust;
    // name the real problem instead of leaking the raw result code.
    const destBalances = await getBalances(destination, horizonUrl).catch(() => null);
    const hasTrust = destBalances?.some(
      (b) => b.code === asset.getCode() && b.issuer === asset.getIssuer(),
    );
    if (destBalances && !hasTrust) {
      throw new Error(
        `Destination ${destination} has no ${asset.getCode()} trustline yet — ` +
        `add one first (POST /api/faucet/usdc for the demo asset)`,
      );
    }
  }
  const result = await submitTx({
    source: escrowAccount,
    operations: Operation.payment({ destination, asset, amount: String(amount) }),
    signers,
    memo: "VaultWork release",
    horizonUrl,
  });
  return {
    txHash: result.hash,
    signedBy: signers.map((k) => k.publicKey()),
    destination,
    amount: String(amount),
    asset: describeAsset(asset),
  };
}

/** Live status of a multisig escrow: balances, signers, thresholds. */
export async function getMultisigEscrow(escrowAccount, horizonUrl) {
  escrowAccount = publicKey(escrowAccount, "escrowAccount");
  const acct = await horizonGet(`/accounts/${encodeURIComponent(escrowAccount)}`, horizonUrl);
  if (!acct) return null;
  return {
    escrowAccount,
    balances: acct.balances.map((b) => ({
      code: b.asset_type === "native" ? "XLM" : b.asset_code,
      issuer: b.asset_type === "native" ? null : b.asset_issuer,
      balance: b.balance,
    })),
    signers: acct.signers.map((s) => ({ key: s.key, weight: s.weight })),
    thresholds: acct.thresholds,
  };
}

/**
 * Build an unsigned release/refund XDR for wallet co-signing: one party
 * signs in Freighter, the second signature is added via
 * POST /api/tx/submit { signedXdr, coSignerSecret } (demo) or by the
 * second party's own wallet in production. Source is the escrow account.
 */
export async function buildReleaseTxXdr({
  escrowAccount,
  destination,
  amount,
  asset: assetSpec,
  horizonUrl,
}) {
  amount = validateAmount(amount);
  escrowAccount = publicKey(escrowAccount, "escrowAccount");
  destination = publicKey(destination, "destination");
  const asset = resolveAsset(assetSpec);
  const acct = await horizonGet(`/accounts/${encodeURIComponent(escrowAccount)}`, horizonUrl);
  if (!acct) throw new Error(`Escrow account ${escrowAccount} not found on testnet`);
  return {
    xdr: buildTxXdr({
      source: escrowAccount,
      sequence: acct.sequence,
      operations: Operation.payment({ destination, asset, amount: String(amount) }),
      memo: "VaultWork release",
    }),
    networkPassphrase: Networks.TESTNET,
    escrowAccount,
    destination,
    amount: String(amount),
    asset: describeAsset(asset),
    signaturesNeeded: 2,
  };
}
