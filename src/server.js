// TahanDulu REST API + static demo UI. Stellar TESTNET only.
//
// Agent-friendly: every escrow action is one HTTP call with JSON in/out,
// so an AI agent (or any script) can create/claim/reclaim escrows
// programmatically. Secrets are accepted per-request for the testnet demo
// and are never stored or logged. Never send mainnet secrets anywhere.

import express from "express";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  claimEscrow,
  createEscrow,
  createFundedAccount,
  escrowPhase,
  getBalance,
  getEscrow,
  listEscrows,
} from "./escrow.js";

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

app.get("/api/health", wrap(async () => ({ ok: true, network: "testnet" })));

// Create + Friendbot-fund a throwaway testnet account (demo onboarding).
app.post("/api/accounts", wrap(async () => createFundedAccount()));

app.get("/api/accounts/:publicKey", wrap(async (req) => ({
  publicKey: req.params.publicKey,
  balanceXLM: await getBalance(req.params.publicKey),
})));

// Create escrow. Body: { clientSecret, freelancer, amount,
//   releaseInSeconds, graceSeconds }  (or absolute releaseAt/reclaimAt)
app.post("/api/escrows", wrap(async (req) => {
  const { clientSecret, freelancer, amount } = req.body ?? {};
  const now = Math.floor(Date.now() / 1000);
  const releaseAt = req.body.releaseAt ?? now + Number(req.body.releaseInSeconds ?? 60);
  const reclaimAt = req.body.reclaimAt ?? releaseAt + Number(req.body.graceSeconds ?? 3600);
  const escrow = await createEscrow({ clientSecret, freelancer, amount, releaseAt, reclaimAt });
  return { ...escrow, phase: escrowPhase(escrow) };
}));

// List open escrows for an account: GET /api/escrows?account=G...
app.get("/api/escrows", wrap(async (req) => {
  if (!req.query.account) throw new Error("Pass ?account=<public key>");
  return { escrows: await listEscrows(req.query.account) };
}));

// Status of one escrow (null = already claimed/reclaimed).
app.get("/api/escrows/:balanceId", wrap(async (req) => {
  const escrow = await getEscrow(req.params.balanceId);
  return { escrow, status: escrow ? "open" : "settled" };
}));

// Freelancer claims inside the window. Body: { secret }
app.post("/api/escrows/:balanceId/claim", wrap(async (req) =>
  claimEscrow({ secret: req.body.secret, balanceId: req.params.balanceId })));

// Client reclaims after the window. Body: { secret }
app.post("/api/escrows/:balanceId/reclaim", wrap(async (req) =>
  claimEscrow({ secret: req.body.secret, balanceId: req.params.balanceId })));

const port = process.env.PORT ?? 3000;
app.listen(port, () => console.log(`TahanDulu demo on http://localhost:${port} (Stellar testnet)`));
