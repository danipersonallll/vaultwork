// VaultWork REST API + static demo UI. Stellar TESTNET only.
//
// Agent-friendly: every escrow action is one HTTP call with JSON in/out,
// so an agent (or any script) can create/approve/release escrows
// programmatically. Secrets are accepted per-request for the testnet demo
// and are never stored or logged. Never send mainnet secrets anywhere.
//
// Two escrow modes:
//   time-lock  POST /api/escrows                 (claimable balance)
//   approval   POST /api/escrows/multisig        (2-of-3 multisig)
// Assets: XLM or demo USDC (see src/assets.js). Full spec: openapi.yaml.

import express from "express";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  addTrustline,
  claimEscrow,
  createEscrow,
  createFundedAccount,
  escrowPhase,
  getBalance,
  getBalances,
  getEscrow,
  issueDemoUsd,
  listEscrows,
} from "./escrow.js";
import {
  createMultisigEscrow,
  getMultisigEscrow,
  releaseMultisig,
} from "./multisig.js";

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

// Demo USD issuer, created lazily in memory (testnet only, worthless).
let demoIssuer = null;
async function getDemoIssuer() {
  if (!demoIssuer) demoIssuer = await createFundedAccount();
  return demoIssuer;
}

app.get("/api/health", wrap(async () => ({ ok: true, network: "testnet", modes: ["time-lock", "approval"] })));

// Create + Friendbot-fund a throwaway testnet account (demo onboarding).
app.post("/api/accounts", wrap(async () => createFundedAccount()));

app.get("/api/accounts/:publicKey", wrap(async (req) => ({
  publicKey: req.params.publicKey,
  balanceXLM: await getBalance(req.params.publicKey),
  balances: await getBalances(req.params.publicKey),
})));

// Demo USDC faucet: trustline + issue test dollars to an account.
// Body: { secret, publicKey, amount }
app.post("/api/faucet/usdc", wrap(async (req) => {
  const issuer = await getDemoIssuer();
  const asset = { code: "USDC", issuer: issuer.publicKey };
  const trust = await addTrustline({ secret: req.body.secret, asset });
  const issued = await issueDemoUsd({
    issuerSecret: issuer.secret,
    destination: req.body.publicKey,
    amount: req.body.amount ?? "1000",
  });
  return { asset, trustlineTx: trust.txHash, issueTx: issued.txHash };
}));

// --- Time-lock mode -----------------------------------------------------
// Create escrow. Body: { clientSecret, freelancer, amount, asset?,
//   releaseInSeconds, graceSeconds }  (or absolute releaseAt/reclaimAt)
app.post("/api/escrows", wrap(async (req) => {
  const { clientSecret, freelancer, amount, asset } = req.body ?? {};
  const now = Math.floor(Date.now() / 1000);
  const releaseAt = req.body.releaseAt ?? now + Number(req.body.releaseInSeconds ?? 60);
  const reclaimAt = req.body.reclaimAt ?? releaseAt + Number(req.body.graceSeconds ?? 3600);
  const escrow = await createEscrow({ clientSecret, freelancer, amount, asset, releaseAt, reclaimAt });
  return { mode: "time-lock", ...escrow, phase: escrowPhase(escrow) };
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
// Body: { clientSecret, freelancer, arbiter, amount, asset? }
app.post("/api/escrows/multisig", wrap(async (req) => {
  const { clientSecret, freelancer, arbiter, amount, asset } = req.body ?? {};
  const escrow = await createMultisigEscrow({ clientSecret, freelancer, arbiter, amount, asset });
  return { mode: "approval", ...escrow };
}));

app.get("/api/escrows/multisig/:account", wrap(async (req) => {
  const escrow = await getMultisigEscrow(req.params.account);
  return { escrow, status: escrow ? "open" : "not-found" };
}));

// Release/refund (partial amount = milestone).
// Body: { signerSecrets: [s1, s2], destination, amount, asset? }
app.post("/api/escrows/multisig/:account/release", wrap(async (req) =>
  releaseMultisig({
    escrowAccount: req.params.account,
    signerSecrets: req.body.signerSecrets,
    destination: req.body.destination,
    amount: req.body.amount,
    asset: req.body.asset,
  })));

const port = process.env.PORT ?? 3000;
app.listen(port, () => console.log(`VaultWork demo on http://localhost:${port} (Stellar testnet)`));
