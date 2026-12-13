// Shareable proof-of-funds links + reputation receipts.
//
// The market-fit story: before starting work, a freelancer sends the
// client ONE link (/?escrow=<id>) that loads live status straight from
// Horizon — amount locked, who the parties are, the rule that nobody
// can take it alone. After settlement, the release transaction becomes
// a reputation receipt: a verifiable record (tx hash + digest) the
// freelancer can show the next client. Anyone can re-derive both from
// public Horizon data; nothing here trusts our server.

import { createHash } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import { getEscrow, getTransaction } from "./escrow.js";
import { getMultisigEscrow } from "./multisig.js";

export const EXPLORER = "https://stellar.expert/explorer/testnet";

/**
 * What kind of escrow id is this? A 72-hex claimable balance id
 * (time-lock mode) or a G... escrow account (approval mode). Pure.
 */
export function classifyEscrowId(id) {
  const s = String(id ?? "").trim();
  if (/^[0-9a-fA-F]{72}$/.test(s)) return { mode: "time-lock", id: s.toLowerCase() };
  try {
    Keypair.fromPublicKey(s);
    return { mode: "approval", id: s };
  } catch {
    throw new Error("Escrow id must be a claimable balance id (72 hex) or an escrow account (G...)");
  }
}

/** Shareable proof link path for an escrow. Pure. */
export function proofLinkPath(id) {
  return `/?escrow=${encodeURIComponent(classifyEscrowId(id).id)}`;
}

/**
 * Live proof-of-funds for either mode, straight from Horizon.
 * Returns a judge/client-readable summary; `locked` is what is still
 * provably in escrow right now.
 */
export async function getProof(id, horizonUrl) {
  const { mode, id: escrowId } = classifyEscrowId(id);
  if (mode === "time-lock") {
    const escrow = await getEscrow(escrowId, horizonUrl);
    if (!escrow) {
      return {
        mode, id: escrowId, status: "settled", locked: [],
        note: "Claimable balance no longer exists: it was claimed or reclaimed. See the settlement transaction receipt.",
        explorer: `${EXPLORER}/claimable-balance/${escrowId}`,
      };
    }
    return {
      mode, id: escrowId, status: "locked",
      locked: [{ amount: escrow.amount, asset: escrow.asset }],
      sponsor: escrow.sponsor,
      claimants: escrow.claimants,
      rule: "Freelancer claims inside the window; client reclaims after it. Predicates are enforced by the ledger.",
      sharePath: proofLinkPath(escrowId),
    };
  }
  const escrow = await getMultisigEscrow(escrowId, horizonUrl);
  if (!escrow) return { mode, id: escrowId, status: "not-found", locked: [] };
  if (!isEscrowShape(escrow)) {
    return { mode, id: escrowId, status: "not-an-escrow", locked: [],
      note: "Account exists but is not a VaultWork 2-of-3 escrow (master weight 0, 3 signers, threshold 2).",
      explorer: `${EXPLORER}/account/${escrowId}` };
  }
  const { locked, reserveXlm } = lockedExcludingReserve(escrow.balances);
  return {
    mode, id: escrowId,
    status: locked.length ? "locked" : "settled",
    locked,
    reserveXlm,
    signers: escrow.signers,
    thresholds: escrow.thresholds,
    rule: "2-of-3 multisig: client+freelancer release, either party+arbiter settles a dispute. Nobody moves funds alone.",
    explorer: `${EXPLORER}/account/${escrowId}`,
    sharePath: proofLinkPath(escrowId),
  };
}

/**
 * Build a reputation receipt from a Horizon transaction + operations.
 * Pure given the Horizon payloads, unit-tested with a fixture.
 * The digest is SHA-256 over the canonical receipt JSON: anyone can
 * re-fetch the tx from Horizon, rebuild, and check the digest matches.
 */
export function buildReceipt({ tx, operations }) {
  if (!tx?.hash) throw new Error("Receipt needs a Horizon transaction");
  const payments = (operations ?? [])
    .filter((op) => ["payment", "claim_claimable_balance", "create_claimable_balance"].includes(op.type))
    .map((op) => ({
      type: op.type,
      from: op.from ?? op.source_account ?? tx.source_account,
      to: op.to ?? op.claimant ?? null,
      amount: op.amount ?? null,
      asset: op.asset_type === "native" || !op.asset_code ? "XLM" : `${op.asset_code}:${op.asset_issuer}`,
      balanceId: op.balance_id ?? null,
    }));
  const receipt = {
    kind: "vaultwork-reputation-receipt",
    version: 1,
    network: "stellar-testnet",
    txHash: tx.hash,
    ledger: tx.ledger,
    createdAt: tx.created_at,
    sourceAccount: tx.source_account,
    memo: tx.memo ?? null,
    successful: tx.successful !== false,
    payments,
    explorer: `${EXPLORER}/tx/${tx.hash}`,
    verify: "Re-fetch this tx from Horizon testnet, rebuild the receipt, compare digest.",
  };
  receipt.digest = createHash("sha256")
    .update(JSON.stringify({ ...receipt, digest: undefined }))
    .digest("hex");
  return receipt;
}

/** Fetch + build a receipt for a settlement tx hash. */
export async function getReceipt(txHash, horizonUrl) {
  const found = await getTransaction(txHash, horizonUrl);
  if (!found) return null;
  return buildReceipt(found);
}

/**
 * Is this account really a VaultWork approval escrow? Master key
 * weight 0, at least 3 weighted signers, medium threshold 2. Pure.
 */
export function isEscrowShape(escrow) {
  if (!escrow?.thresholds || !Array.isArray(escrow.signers)) return false;
  const master = escrow.signers.find((s) => s.key === escrow.escrowAccount);
  const weighted = escrow.signers.filter((s) => s.weight > 0);
  return escrow.thresholds.med_threshold === 2 && weighted.length >= 3
    && (!master || master.weight === 0);
}

/**
 * Locked funds excluding the account reserve. The escrow account
 * always holds ~3-3.5 XLM of reserve/fees that is NOT escrowed money:
 * counting it made settled escrows report "locked" forever. Rules:
 * non-native balances are locked in full; native XLM counts only
 * above the 3 XLM reserve when it is the escrow asset, and not at
 * all when a non-native asset is present (then XLM is pure reserve).
 * Pure, unit-tested.
 */
export function lockedExcludingReserve(balances) {
  const RESERVE = 3;
  const nonNative = balances.filter((b) => b.code !== "XLM" && Number(b.balance) > 0);
  // A zero non-native balance still proves this was a USD escrow whose
  // XLM (3.5 reserve) is not escrowed money.
  const hasNonNativeEntry = balances.some((b) => b.code !== "XLM");
  const native = balances.find((b) => b.code === "XLM");
  const nativeBal = Number(native?.balance ?? 0);
  const locked = nonNative.map((b) => ({ amount: b.balance, asset: b.code, issuer: b.issuer }));
  let reserveXlm = nativeBal;
  if (!hasNonNativeEntry && nativeBal > RESERVE) {
    locked.push({ amount: (nativeBal - RESERVE).toFixed(7), asset: "XLM", issuer: null });
    reserveXlm = RESERVE;
  }
  return { locked, reserveXlm: Number(reserveXlm.toFixed(7)) };
}
