// VaultWork REST API + static demo UI. Stellar TESTNET only.
//
// Agent-friendly: every escrow action is one HTTP call with JSON in/out,
// so an agent (or any script) can create/approve/release escrows
// programmatically. Wallet users sign client-side instead: the server
// builds unsigned XDR (/api/tx/*), Freighter signs it, the signed XDR
// comes back for submission — secrets never leave the device. The
// per-request-secret demo endpoints remain for agents/scripts on
// testnet; secrets are never stored or logged. Never send mainnet
// secrets anywhere.
//
// Two escrow modes:
//   time-lock  POST /api/escrows                 (claimable balance)
//   approval   POST /api/escrows/multisig        (2-of-3 multisig)
// Assets: XLM or USDC (issuer from USDC_ISSUER env, default Circle
// testnet USDC; "demo" = runtime-issued test asset, see src/assets.js).
// Shareable proof links: /?escrow=<id> backed by GET /api/proof/:id.
// Reputation receipts: GET /api/receipt/:txHash. Spec: openapi.yaml.

import express from "express";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { resolveUsdcConfig } from "./assets.js";
import {
  addSignature,
  addTrustline,
  buildClaimTxXdr,
  claimEscrow,
  createEscrow,
  createFundedAccount,
  escrowPhase,
  getBalance,
  getBalances,
  getEscrow,
  issueDemoUsd,
  listEscrows,
  submitSignedXdr,
} from "./escrow.js";
import {
  buildReleaseTxXdr,
  createMultisigEscrow,
  getMultisigEscrow,
  releaseMultisig,
} from "./multisig.js";
import { getProof, getReceipt, proofLinkPath } from "./proof.js";
import { ESCROW_CONTRACT_ID, getContractState } from "./soroban.js";
import { STREAMING_CONTRACT_ID, getStreamState } from "./streaming.js";
import { getFxQuote } from "./fx.js";
import { LAST_AGENT_RUN } from "./agentRun.js";

const app = express();
app.use(express.json());
app.use(express.static(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public")));

const wrap = (fn) => async (req, res) => {
  try {
    res.json(await fn(req));
  } catch (e) {
    const horizon = e?.response?.data?.extras?.result_codes;
    res.status(400).json({
      error: horizon ? `Stellar rejected the transaction: ${JSON.stringify(horizon)}` : e.message,
    });
  }
};

const usdc = resolveUsdcConfig();

// Demo USD issuer, created lazily in memory (only in USDC_ISSUER=demo).
let demoIssuer = null;
async function getDemoIssuer() {
  if (!demoIssuer) demoIssuer = await createFundedAccount();
  return demoIssuer;
}
async function usdcAsset() {
  if (usdc.mode === "demo") {
    const issuer = await getDemoIssuer();
    return { code: "USDC", issuer: issuer.publicKey };
  }
  return usdc.asset;
}

app.get("/api/health", wrap(async () => ({
  ok: true, version: 5, network: "testnet",
  modes: ["time-lock", "approval", "soroban-contract", "streaming"], usdcMode: usdc.mode,
  sorobanContract: ESCROW_CONTRACT_ID, streamingContract: STREAMING_CONTRACT_ID,
})));

app.get("/api/config", wrap(async () => ({
  network: "testnet",
  horizon: "https://horizon-testnet.stellar.org",
  usdc: { mode: usdc.mode, asset: await usdcAsset(), faucetUrl: usdc.faucetUrl, note: usdc.note },
})));

// Soroban contract mode: live state of the deployed escrow contract.
app.get("/api/contract", wrap(async () => getContractState()));
app.get("/api/contract/:id", wrap(async (req) => getContractState(req.params.id)));

// Streaming milestone mode: live vesting state of the deployed
// streaming escrow contract (vested/withdrawable tick up per second).
app.get("/api/stream", wrap(async () => getStreamState()));
app.get("/api/stream/:id", wrap(async (req) => getStreamState(req.params.id)));

// Live FX quote: XLM -> USDC via Horizon mainnet path finding
// (read-only, labeled) + IDR estimate. ?amount=100
app.get("/api/fx", wrap(async (req) => getFxQuote(req.query.amount ?? "100")));

// Last recorded autonomous agent-hire run (scripts/agent-hire.mjs).
app.get("/api/agent/last", wrap(async () => LAST_AGENT_RUN));

// Create + Friendbot-fund a throwaway testnet account (demo onboarding).
app.post("/api/accounts", wrap(async () => createFundedAccount()));

app.get("/api/accounts/:publicKey", wrap(async (req) => ({
  publicKey: req.params.publicKey,
  balanceXLM: await getBalance(req.params.publicKey),
  balances: await getBalances(req.params.publicKey),
})));

// USDC onboarding. Demo mode: trustline + issue test dollars.
// Circle/custom mode: trustline only; fund at the Circle faucet
// (web captcha, no API — we cannot mint Circle's asset).
// Body: { secret, publicKey, amount? }
app.post("/api/faucet/usdc", wrap(async (req) => {
  const asset = await usdcAsset();
  const trust = await addTrustline({ secret: req.body.secret, asset });
  if (usdc.mode !== "demo") {
    return {
      asset, mode: usdc.mode, trustlineTx: trust.txHash, issued: false,
      faucetUrl: usdc.faucetUrl,
      note: `Trustline added. Get testnet USDC at ${usdc.faucetUrl} (select Stellar testnet, paste your address), then escrow it.`,
    };
  }
  const issuer = await getDemoIssuer();
  const issued = await issueDemoUsd({
    issuerSecret: issuer.secret,
    destination: req.body.publicKey,
    amount: req.body.amount ?? "1000",
  });
  return { asset, mode: usdc.mode, trustlineTx: trust.txHash, issueTx: issued.txHash, issued: true };
}));

// --- Shareable proof-of-funds + reputation receipts ---------------------
app.get("/api/proof/:id", wrap(async (req) => getProof(req.params.id)));
app.get("/api/receipt/:txHash", wrap(async (req) => {
  const receipt = await getReceipt(req.params.txHash);
  if (!receipt) throw new Error("Transaction not found on testnet");
  return { receipt };
}));

// --- Wallet signing (Freighter): build unsigned XDR, submit signed -----
// Body: { source, balanceId } -> unsigned claim XDR for the claimant.
app.post("/api/tx/claim/build", wrap(async (req) =>
  buildClaimTxXdr({ source: req.body.source, balanceId: req.body.balanceId })));

// Body: { destination, amount, asset? } on a multisig escrow account.
app.post("/api/escrows/multisig/:account/release/build", wrap(async (req) =>
  buildReleaseTxXdr({
    escrowAccount: req.params.account,
    destination: req.body.destination,
    amount: req.body.amount,
    asset: req.body.asset,
  })));

// Submit a wallet-signed XDR. Optional coSignerSecret adds the second
// multisig signature server-side (demo arbiter/freelancer); in
// production the second party signs in their own wallet instead.
app.post("/api/tx/submit", wrap(async (req) => {
  let envelope = req.body.signedXdr;
  if (!envelope) throw new Error("Pass signedXdr");
  if (req.body.coSignerSecret) envelope = addSignature(envelope, req.body.coSignerSecret);
  const result = await submitSignedXdr(envelope);
  return { txHash: result.hash, receiptPath: `/api/receipt/${result.hash}` };
}));

// --- Time-lock mode -----------------------------------------------------
app.post("/api/escrows", wrap(async (req) => {
  const { clientSecret, freelancer, amount, asset } = req.body ?? {};
  const now = Math.floor(Date.now() / 1000);
  const releaseAt = req.body.releaseAt ?? now + Number(req.body.releaseInSeconds ?? 60);
  const reclaimAt = req.body.reclaimAt ?? releaseAt + Number(req.body.graceSeconds ?? 3600);
  const escrow = await createEscrow({ clientSecret, freelancer, amount, asset, releaseAt, reclaimAt });
  return { mode: "time-lock", ...escrow, phase: escrowPhase(escrow), sharePath: proofLinkPath(escrow.balanceId) };
}));

app.get("/api/escrows", wrap(async (req) => {
  if (!req.query.account) throw new Error("Pass ?account=<public key>");
  return { escrows: await listEscrows(req.query.account) };
}));

app.get("/api/escrows/:balanceId", wrap(async (req) => {
  const escrow = await getEscrow(req.params.balanceId);
  return { escrow, status: escrow ? "open" : "settled" };
}));

app.post("/api/escrows/:balanceId/claim", wrap(async (req) =>
  claimEscrow({ secret: req.body.secret, balanceId: req.params.balanceId })));

app.post("/api/escrows/:balanceId/reclaim", wrap(async (req) =>
  claimEscrow({ secret: req.body.secret, balanceId: req.params.balanceId })));

// --- Approval mode (2-of-3 multisig) ------------------------------------
app.post("/api/escrows/multisig", wrap(async (req) => {
  const { clientSecret, freelancer, arbiter, amount, asset } = req.body ?? {};
  const escrow = await createMultisigEscrow({ clientSecret, freelancer, arbiter, amount, asset });
  return { mode: "approval", ...escrow, sharePath: proofLinkPath(escrow.escrowAccount) };
}));

app.get("/api/escrows/multisig/:account", wrap(async (req) => {
  const escrow = await getMultisigEscrow(req.params.account);
  return { escrow, status: escrow ? "open" : "not-found" };
}));

app.post("/api/escrows/multisig/:account/release", wrap(async (req) =>
  releaseMultisig({
    escrowAccount: req.params.account,
    signerSecrets: req.body.signerSecrets,
    destination: req.body.destination,
    amount: req.body.amount,
    asset: req.body.asset,
  })));

export default app;

// Listen only when run directly (node src/server.js), so the app can
// also be imported by serverless wrappers. PORT comes from the host
// (Render/Railway/Fly inject it); bind 0.0.0.0 for containers.
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  const port = process.env.PORT ?? 3000;
  app.listen(port, "0.0.0.0", () =>
    console.log(`VaultWork v3 on http://0.0.0.0:${port} (Stellar testnet, USDC mode: ${usdc.mode})`));
}
