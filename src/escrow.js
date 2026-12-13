// VaultWork core: milestone escrow on Stellar claimable balances (testnet).
//
// Design (honest, time-predicate based — claimable balance predicates are
// time conditions only, there is no signature/approval condition):
//   * Client locks XLM in a claimable balance with two claimants.
//   * Freelancer may claim only inside the window [releaseAt, reclaimAt):
//       predicate = AND(NOT before releaseAt, before reclaimAt)
//     => payment unlocks automatically at the milestone date; the client
//        cannot stiff the freelancer after that point.
//   * Client may reclaim at/after reclaimAt (releaseAt + grace period):
//       predicate = NOT before reclaimAt
//     => if the freelancer ghosts and never claims inside the window,
//        the client gets the money back. No race: after reclaimAt the
//        freelancer predicate is false forever.
// This is "time-lock mode". For approval-based early release see
// src/multisig.js ("approval mode": 2-of-3 multisig escrow account).
// Both modes are asset-agnostic (XLM or a USD asset, see src/assets.js).

import {
  Account,
  Asset,
  BASE_FEE,
  Claimant,
  Keypair,
  Memo,
  Networks,
  Operation,
  Transaction,
  TransactionBuilder,
  getClaimableBalanceIdFromResult,
  xdr,
} from "@stellar/stellar-sdk";
import { describeAsset, resolveAsset } from "./assets.js";

export const TESTNET_HORIZON = "https://horizon-testnet.stellar.org";
export const FRIENDBOT = "https://friendbot.stellar.org";

// All Horizon I/O goes through plain fetch (the SDK's bundled HTTP client
// hangs behind some proxies; Horizon's REST API is simple JSON).
// Retry transient network failures (flaky proxies drop sockets).
export async function fetchRetry(url, options, attempts = 5) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fetch(url, options);
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
    }
  }
  throw lastErr;
}

export async function horizonGet(path, horizonUrl = TESTNET_HORIZON) {
  const res = await fetchRetry(`${horizonUrl}${path}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Horizon HTTP ${res.status} on ${path}`);
  return res.json();
}

/** Validate an XLM amount string: positive, max 7 decimals, sane ceiling. */
export function validateAmount(amount) {
  const s = String(amount).trim();
  if (!/^\d+(\.\d{1,7})?$/.test(s)) {
    throw new Error(`Invalid amount "${amount}": use a positive number with at most 7 decimals`);
  }
  const n = Number(s);
  if (!(n > 0)) throw new Error("Amount must be greater than 0");
  if (n > 1_000_000) throw new Error("Amount exceeds demo ceiling of 1,000,000 XLM");
  return s;
}

/** Validate release/grace timing (unix seconds). */
export function validateTiming(releaseAt, reclaimAt, nowSec = Math.floor(Date.now() / 1000)) {
  if (!Number.isInteger(releaseAt) || !Number.isInteger(reclaimAt)) {
    throw new Error("releaseAt and reclaimAt must be unix seconds (integers)");
  }
  if (releaseAt <= nowSec) throw new Error("releaseAt must be in the future");
  if (reclaimAt <= releaseAt) throw new Error("reclaimAt must be after releaseAt (grace period)");
  return { releaseAt, reclaimAt };
}

/** Build the two claimants for an escrow. Pure function, unit-tested. */
export function buildClaimants({ freelancer, client, releaseAt, reclaimAt }) {
  Keypair.fromPublicKey(freelancer); // throws on malformed address
  Keypair.fromPublicKey(client);
  if (freelancer === client) throw new Error("Freelancer and client must differ");
  validateTiming(releaseAt, reclaimAt, 0); // structural check only
  const freelancerPredicate = Claimant.predicateAnd(
    Claimant.predicateNot(Claimant.predicateBeforeAbsoluteTime(String(releaseAt))),
    Claimant.predicateBeforeAbsoluteTime(String(reclaimAt)),
  );
  const clientPredicate = Claimant.predicateNot(
    Claimant.predicateBeforeAbsoluteTime(String(reclaimAt)),
  );
  return [
    new Claimant(freelancer, freelancerPredicate),
    new Claimant(client, clientPredicate),
  ];
}

/** Where is an escrow in its lifecycle right now? Pure, unit-tested. */
export function escrowPhase({ releaseAt, reclaimAt }, nowSec = Math.floor(Date.now() / 1000)) {
  if (nowSec < releaseAt) return "locked"; // nobody can claim yet
  if (nowSec < reclaimAt) return "claimable"; // freelancer window open
  return "reclaimable"; // freelancer window closed, client can reclaim
}

/** Generate a fresh testnet keypair and fund it via Friendbot. */
export async function createFundedAccount() {
  const kp = Keypair.random();
  const res = await fetchRetry(`${FRIENDBOT}/?addr=${encodeURIComponent(kp.publicKey())}`);
  if (!res.ok) throw new Error(`Friendbot funding failed: HTTP ${res.status}`);
  return { publicKey: kp.publicKey(), secret: kp.secret() };
}

/**
 * Build, sign and submit a transaction.
 * `operation` may be one operation or an array. `extraSigners` are
 * additional Keypairs (multisig escrow releases need 2-of-3 signatures;
 * the source account itself may have master weight 0, in which case
 * sourceKp only identifies the account and must NOT be passed as signer —
 * use submitTx with signers explicitly).
 */
/**
 * Build an unsigned transaction XDR. This is the wallet-signing path:
 * the server builds, Freighter (or any wallet) signs client-side, the
 * signed XDR comes back for submission. Secrets never leave the device.
 * `sequence` is the source account's current sequence (string).
 */
export function buildTxXdr({ source, sequence, operations, memo }) {
  const sourcePub = typeof source === "string" ? source : source.publicKey();
  Keypair.fromPublicKey(sourcePub);
  const account = new Account(sourcePub, String(sequence));
  const builder = new TransactionBuilder(account, {
    fee: String(Number(BASE_FEE) * Math.max(1, [].concat(operations).length)),
    networkPassphrase: Networks.TESTNET,
  });
  for (const op of [].concat(operations)) builder.addOperation(op);
  if (memo) builder.addMemo(Memo.text(String(memo).slice(0, 28)));
  return builder.setTimeout(300).build().toXDR();
}

/** Add one signature to an XDR envelope, return the new XDR. */
export function addSignature(xdrEnvelope, secret) {
  const tx = new Transaction(xdrEnvelope, Networks.TESTNET);
  tx.sign(Keypair.fromSecret(secret));
  return tx.toXDR();
}

/** Submit an already-signed XDR envelope to Horizon. */
export async function submitSignedXdr(xdrEnvelope, horizonUrl = TESTNET_HORIZON) {
  // Validate it parses as a testnet transaction before sending.
  new Transaction(xdrEnvelope, Networks.TESTNET);
  const res = await fetchRetry(`${horizonUrl}/transactions`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ tx: xdrEnvelope }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const codes = data?.extras?.result_codes;
    const err = new Error(
      codes ? `Stellar rejected: ${JSON.stringify(codes)}` : `Horizon HTTP ${res.status}`,
    );
    err.response = { status: res.status, data };
    throw err;
  }
  return data;
}

export async function submitTx({ source, operations, signers, memo, horizonUrl = TESTNET_HORIZON }) {
  const sourcePub = typeof source === "string" ? source : source.publicKey();
  const acct = await horizonGet(`/accounts/${sourcePub}`, horizonUrl);
  if (!acct) throw new Error(`Account ${sourcePub} not found on testnet (fund it first)`);
  const unsigned = buildTxXdr({ source: sourcePub, sequence: acct.sequence, operations, memo });
  const tx = new Transaction(unsigned, Networks.TESTNET);
  for (const kp of signers) tx.sign(kp);
  const res = await fetchRetry(`${horizonUrl}/transactions`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ tx: tx.toXDR() }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const codes = data?.extras?.result_codes;
    const err = new Error(
      codes ? `Stellar rejected: ${JSON.stringify(codes)}` : `Horizon HTTP ${res.status}`,
    );
    err.response = { status: res.status, data };
    throw err;
  }
  return data; // { hash, result_xdr, ... }
}

async function submit(sourceKp, operation, horizonUrl = TESTNET_HORIZON) {
  return submitTx({ source: sourceKp, operations: operation, signers: [sourceKp], horizonUrl });
}

/**
 * Create a time-lock escrow: client locks `amount` of `asset`
 * (default XLM; pass {code, issuer} for USDC-style assets — the
 * freelancer needs a trustline to that asset before claiming).
 * Returns { balanceId, txHash, releaseAt, reclaimAt, asset }.
 */
export async function createEscrow({
  clientSecret,
  freelancer,
  amount,
  asset: assetSpec,
  releaseAt,
  reclaimAt,
  horizonUrl,
}) {
  const clientKp = Keypair.fromSecret(clientSecret);
  validateAmount(amount);
  validateTiming(releaseAt, reclaimAt);
  const asset = resolveAsset(assetSpec);
  const claimants = buildClaimants({
    freelancer,
    client: clientKp.publicKey(),
    releaseAt,
    reclaimAt,
  });
  const result = await submit(
    clientKp,
    Operation.createClaimableBalance({
      asset,
      amount: String(amount),
      claimants,
    }),
    horizonUrl,
  );
  const balanceId = getClaimableBalanceIdFromResult(
    xdr.TransactionResult.fromXDR(result.result_xdr, "base64"), 0,
  );
  return { balanceId, txHash: result.hash, releaseAt, reclaimAt, asset: describeAsset(asset) };
}

/** Add a trustline so an account can hold/claim a non-native asset. */
export async function addTrustline({ secret, asset: assetSpec, horizonUrl }) {
  const kp = Keypair.fromSecret(secret);
  const asset = resolveAsset(assetSpec);
  if (asset.isNative()) return { txHash: null, note: "XLM needs no trustline" };
  const result = await submit(kp, Operation.changeTrust({ asset }), horizonUrl);
  return { txHash: result.hash, asset: describeAsset(asset) };
}

/**
 * Demo USD faucet: the issuer account sends freshly issued test "USDC"
 * to `destination` (which must already trust the asset). On mainnet this
 * step is replaced by buying real Circle USDC; the escrow flow after it
 * is identical.
 */
export async function issueDemoUsd({ issuerSecret, destination, amount, horizonUrl }) {
  const issuerKp = Keypair.fromSecret(issuerSecret);
  validateAmount(amount);
  Keypair.fromPublicKey(destination);
  const asset = new Asset("USDC", issuerKp.publicKey());
  const result = await submit(
    issuerKp,
    Operation.payment({ destination, asset, amount: String(amount) }),
    horizonUrl,
  );
  return { txHash: result.hash, asset: describeAsset(asset) };
}

/** Claim (freelancer, inside window) or reclaim (client, after window). */
export async function claimEscrow({ secret, balanceId, horizonUrl }) {
  const kp = Keypair.fromSecret(secret);
  const result = await submit(
    kp,
    Operation.claimClaimableBalance({ balanceId }),
    horizonUrl,
  );
  return { txHash: result.hash, claimedBy: kp.publicKey() };
}

/** Fetch one escrow's live status from Horizon. Returns null if gone (claimed). */
export async function getEscrow(balanceId, horizonUrl) {
  const cb = await horizonGet(`/claimable_balances/${balanceId}`, horizonUrl);
  return cb ? normalize(cb) : null;
}

/** List open escrows where `account` is a claimant. */
export async function listEscrows(account, horizonUrl) {
  Keypair.fromPublicKey(account);
  const page = await horizonGet(
    `/claimable_balances?claimant=${account}&limit=50&order=desc`,
    horizonUrl,
  );
  return (page?._embedded?.records ?? []).map(normalize);
}

function normalize(cb) {
  return {
    balanceId: cb.id,
    amount: cb.amount,
    asset: cb.asset === "native" ? "XLM" : cb.asset,
    sponsor: cb.sponsor,
    claimants: cb.claimants.map((c) => ({
      destination: c.destination,
      predicate: c.predicate,
    })),
    lastModifiedLedger: cb.last_modified_ledger,
  };
}

/** Native XLM balance of an account (string), or null if unfunded. */
export async function getBalance(publicKey, horizonUrl) {
  const acct = await horizonGet(`/accounts/${publicKey}`, horizonUrl);
  if (!acct) return null;
  const native = acct.balances.find((b) => b.asset_type === "native");
  return native ? native.balance : "0";
}

/** All balances of an account: [{code, issuer, balance}], or null. */
export async function getBalances(publicKey, horizonUrl) {
  const acct = await horizonGet(`/accounts/${publicKey}`, horizonUrl);
  if (!acct) return null;
  return acct.balances.map((b) => ({
    code: b.asset_type === "native" ? "XLM" : b.asset_code,
    issuer: b.asset_type === "native" ? null : b.asset_issuer,
    balance: b.balance,
  }));
}

/**
 * Build an unsigned claim/reclaim XDR for wallet signing (Freighter).
 * Source is the claimant's own account; they sign in their wallet.
 */
export async function buildClaimTxXdr({ source, balanceId, horizonUrl = TESTNET_HORIZON }) {
  Keypair.fromPublicKey(source);
  if (!/^[0-9a-fA-F]{72}$/.test(balanceId)) throw new Error("Invalid claimable balance id");
  const acct = await horizonGet(`/accounts/${source}`, horizonUrl);
  if (!acct) throw new Error(`Account ${source} not found on testnet (fund it first)`);
  return {
    xdr: buildTxXdr({
      source,
      sequence: acct.sequence,
      operations: Operation.claimClaimableBalance({ balanceId }),
      memo: "VaultWork claim",
    }),
    networkPassphrase: Networks.TESTNET,
    source,
    balanceId,
  };
}

/** Fetch a transaction + its operations from Horizon (for receipts). */
export async function getTransaction(txHash, horizonUrl = TESTNET_HORIZON) {
  if (!/^[0-9a-fA-F]{64}$/.test(txHash)) throw new Error("Invalid transaction hash");
  const tx = await horizonGet(`/transactions/${txHash}`, horizonUrl);
  if (!tx) return null;
  const ops = await horizonGet(`/transactions/${txHash}/operations?limit=50`, horizonUrl);
  return { tx, operations: ops?._embedded?.records ?? [] };
}
