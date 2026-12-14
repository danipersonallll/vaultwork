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
// Four escrow modes:
//   time-lock  POST /api/escrows                 (claimable balance)
//   approval   POST /api/escrows/multisig        (2-of-3 multisig)
//   soroban    GET  /api/contract                (deployed contract)
//   streaming  GET  /api/stream                  (vesting per second)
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
  getBalances,
  getEscrow,
  issueDemoUsd,
  listEscrows,
  publicKey,
  secretKeypair,
  submitSignedXdr,
  validateAmount,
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
import {
  anchorEvidence, buildEvidenceTxXdr, buildTrustlineTxXdr,
  buildWalletEscrowTx, fundWallet, getAnchoredEvidence,
} from "./wallet.js";
import { MILESTONE_TEMPLATES, templateSplit, splitMilestones, validateDispute, mainnetReadiness, deliverWebhook } from "./v7.js";

const app = express();
app.disable("x-powered-by");
app.set("case sensitive routing", true);
// Security headers + CORS (public testnet demo API; agents may call it
// cross-origin from a browser — secrets are always caller-supplied).
app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy":
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
  });
  if (req.method === "OPTIONS") return res.status(204).end();
  next();
});
app.use(express.json({ limit: "64kb", strict: false }));
// Normalize body: handlers may always assume an object.
app.use((req, res, next) => {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) req.body = {};
  next();
});
// Tiny per-IP rate limit for account creation / faucet (Friendbot drain).
const hits = new Map();
function rateLimit(req, res, next) {
  const key = req.ip ?? "unknown";
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= 60) return res.status(429).json({ error: "Rate limit: max 60 account/faucet calls per minute" });
  list.push(now); hits.set(key, list);
  next();
}
app.use(express.static(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public")));

const wrap = (fn) => async (req, res) => {
  try {
    res.json(await fn(req));
  } catch (e) {
    const horizon = e?.response?.data?.extras?.result_codes;
    const body = {
      error: horizon ? `Stellar rejected the transaction: ${JSON.stringify(horizon)}` : e.message,
    };
    if (e?.escrowAccount) { body.escrowAccount = e.escrowAccount; body.stage = e.stage; }
    res.status(e?.status ?? 400).json(body);
  }
};
const notFound = (msg) => Object.assign(new Error(msg), { status: 404 });

const usdc = resolveUsdcConfig();
// Wallet endpoints accept asset "XLM" | "USDC" | {code, issuer}; "USDC"
// resolves to the configured issuer (demo runtime asset or Circle).
async function walletAssetSpec(spec) {
  if (spec === "USDC") return usdcAsset();
  return spec;
}

// Demo USD issuer, created lazily in memory (only in USDC_ISSUER=demo).
// The PROMISE is memoized: parallel first hits must share one issuer,
// or config/faucet/escrow disagree about which asset is "USDC".
let demoIssuerPromise = null;
function getDemoIssuer() {
  demoIssuerPromise ??= createFundedAccount().catch((e) => {
    demoIssuerPromise = null; // allow retry after a transient failure
    throw e;
  });
  return demoIssuerPromise;
}
async function usdcAsset() {
  if (usdc.mode === "demo") {
    const issuer = await getDemoIssuer();
    return { code: "USDC", issuer: issuer.publicKey };
  }
  return usdc.asset;
}

app.get("/api/health", wrap(async () => ({
  ok: true, version: 7, network: "testnet",
  modes: ["time-lock", "approval", "soroban-contract", "streaming"], usdcMode: usdc.mode,
  features: ["wallet-client-escrow", "evidence-anchoring", "proof-links", "receipts", "agent-api", "live-fx", "dispute-flow", "milestone-templates", "escrow-dashboard", "webhook", "mainnet-readiness"],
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
app.get("/api/fx", wrap(async (req) => {
  // ?amount[]=5 / ?amount[a]=5 must not silently quote the default.
  if (req.query.amount === undefined &&
      (/[?&]amount(\[|%5B|=)/i.test(req.originalUrl) ||
       Object.keys(req.query).some((k) => k.startsWith("amount")))) {
    throw new Error("amount must be a single XLM number between 1 and 1,000,000");
  }
  return getFxQuote(req.query.amount ?? "100");
}));

// Last recorded autonomous agent-hire run (scripts/agent-hire.mjs).
app.get("/api/agent/last", wrap(async () => LAST_AGENT_RUN));

// Create + Friendbot-fund a throwaway testnet account (demo onboarding).
app.post("/api/accounts", rateLimit, wrap(async () => createFundedAccount()));

app.get("/api/accounts/:publicKey", wrap(async (req) => {
  const pk = publicKey(req.params.publicKey);
  const balances = await getBalances(pk);
  return {
    publicKey: pk,
    balanceXLM: balances?.find((b) => b.code === "XLM")?.balance ?? null,
    balances,
  };
}));

// USDC onboarding. Demo mode: trustline + issue test dollars.
// Circle/custom mode: trustline only; fund at the Circle faucet
// (web captcha, no API — we cannot mint Circle's asset).
// Body: { secret, publicKey, amount? }
app.post("/api/faucet/usdc", rateLimit, wrap(async (req) => {
  // Validate everything BEFORE submitting the trustline transaction.
  const kp = secretKeypair(req.body.secret);
  const pk = publicKey(req.body.publicKey);
  if (pk !== kp.publicKey()) throw new Error("publicKey does not match secret");
  if (req.body.amount !== undefined) validateAmount(req.body.amount);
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
  if (!receipt) throw notFound("Transaction not found on testnet");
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

// --- Wallet as client (v6) + evidence anchoring -------------------------
// The connected Freighter wallet IS the client: server builds one atomic
// create+lockdown+fund tx pre-signed by the escrow master key, wallet
// co-signs on-device, POST /api/tx/submit lands it. Body:
// { client, freelancer, arbiter, amount, asset? }
app.post("/api/wallet/escrow/build", wrap(async (req) => {
  const built = await buildWalletEscrowTx({
    client: req.body.client, freelancer: req.body.freelancer,
    arbiter: req.body.arbiter, amount: req.body.amount,
    asset: await walletAssetSpec(req.body.asset),
  });
  return { mode: "approval", ...built, sharePath: proofLinkPath(built.escrowAccount) };
}));

// Friendbot-fund a wallet address so a judge's fresh Freighter can play.
app.post("/api/wallet/fund", rateLimit, wrap(async (req) =>
  fundWallet({ publicKey: req.body.publicKey })));

// Unsigned trustline XDR for wallet USDC onboarding. Body: { source, asset? }
app.post("/api/tx/trustline/build", wrap(async (req) =>
  buildTrustlineTxXdr({ source: req.body.source, asset: await walletAssetSpec(req.body.asset) })));

// Demo-mode only: issue test USDC to a wallet that already trusts the
// demo asset (the secret-based faucet cannot serve a wallet). Circle
// mode: fund at the Circle faucet instead — we cannot mint their asset.
app.post("/api/wallet/usdc/issue", rateLimit, wrap(async (req) => {
  if (usdc.mode !== "demo") {
    throw new Error(`USDC mode is ${usdc.mode}: fund at ${usdc.faucetUrl} instead`);
  }
  const pk = publicKey(req.body.publicKey);
  if (req.body.amount !== undefined) validateAmount(req.body.amount);
  const asset = await usdcAsset();
  const balances = await getBalances(pk);
  if (!balances?.some((b) => b.code === "USDC" && b.issuer === asset.issuer)) {
    throw new Error("Wallet has no trustline for the demo USDC yet — POST /api/tx/trustline/build, sign, submit first");
  }
  const issuer = await getDemoIssuer();
  const issued = await issueDemoUsd({
    issuerSecret: issuer.secret, destination: pk, amount: req.body.amount ?? "1000",
  });
  return { asset, mode: usdc.mode, issueTx: issued.txHash, issued: true };
}));

// Dispute/delivery evidence: SHA-256(escrowId|evidence) anchored
// on-chain as a manageData entry. Build for wallet signing, or anchor
// directly with a demo/agent secret. Read back with GET.
app.post("/api/evidence/build", wrap(async (req) =>
  buildEvidenceTxXdr({ source: req.body.source, escrowId: req.body.escrowId, evidence: req.body.evidence })));
app.post("/api/evidence", wrap(async (req) =>
  anchorEvidence({ secret: req.body.secret, escrowId: req.body.escrowId, evidence: req.body.evidence })));
app.get("/api/evidence/:account", wrap(async (req) => {
  const anchored = await getAnchoredEvidence(req.params.account);
  if (!anchored) throw notFound("Account not found on testnet");
  return anchored;
}));

// --- Time-lock mode -----------------------------------------------------
app.post("/api/escrows", wrap(async (req) => {
  const { clientSecret, freelancer, amount, asset } = req.body;
  const now = Math.floor(Date.now() / 1000);
  const secs = (v, dflt, name) => {
    if (v === undefined) return dflt;
    if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`${name} must be a number of seconds`);
    return v;
  };
  const releaseAt = req.body.releaseAt ?? now + secs(req.body.releaseInSeconds, 60, "releaseInSeconds");
  const reclaimAt = req.body.reclaimAt ?? releaseAt + secs(req.body.graceSeconds, 3600, "graceSeconds");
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
  const { clientSecret, freelancer, arbiter, amount, asset } = req.body;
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


// --- v7: templates, dispute, webhook, mainnet readiness ---------------
app.get("/api/templates", wrap(async () => ({ templates: MILESTONE_TEMPLATES })));
app.post("/api/templates/split", wrap(async (req) =>
  req.body.template ? templateSplit(req.body.template, req.body.amount)
    : { milestones: splitMilestones(req.body.amount, req.body.percents) }));
app.get("/api/mainnet/readiness", wrap(async () => mainnetReadiness()));
app.post("/api/webhooks/test", rateLimit, wrap(async (req) => {
  if (!req.body.url) throw new Error("Pass url (https public host)");
  return deliverWebhook(req.body.url, { event: "webhook.test", escrow: req.body.escrow ?? null, at: new Date().toISOString() });
}));
// Dispute resolution: arbiter + winning party settle. Parties are
// verified against the escrow's on-chain signer set; destination is
// forced to the winner. Body: { outcome, parties:{client,freelancer,
// arbiter}, signerSecrets:[arbiter, party], amount, asset? }
app.post("/api/escrows/multisig/:account/dispute/resolve", wrap(async (req) => {
  const { outcome, parties, signerSecrets, amount, asset } = req.body;
  if (!parties?.client || !parties?.freelancer || !parties?.arbiter)
    throw new Error("Pass parties {client, freelancer, arbiter}");
  const escrow = await getMultisigEscrow(req.params.account);
  if (!escrow) throw notFound("Escrow account not found on testnet");
  const signerKeys = new Set(escrow.signers.filter((x) => x.weight > 0).map((x) => x.key));
  for (const role of ["client", "freelancer", "arbiter"])
    if (!signerKeys.has(parties[role])) throw new Error(`${role} is not a signer of this escrow`);
  const { winner } = validateDispute({ outcome, destination: outcome === "release" ? parties.freelancer : parties.client, parties });
  if (!Array.isArray(signerSecrets) || signerSecrets.length !== 2)
    throw new Error("signerSecrets must be [arbiterSecret, partySecret]");
  const signerPks = signerSecrets.map((x, i) => secretKeypair(x, `signerSecrets[${i}]`).publicKey());
  if (!signerPks.includes(parties.arbiter)) throw new Error("dispute resolution must be co-signed by the arbiter");
  const party = outcome === "release" ? parties.freelancer : parties.client;
  if (!signerPks.includes(party)) throw new Error(`dispute ${outcome} must be co-signed by the ${outcome === "release" ? "freelancer" : "client"}`);
  const settled = await releaseMultisig({ escrowAccount: req.params.account, signerSecrets, destination: winner, amount, asset });
  return { dispute: outcome, winner, ...settled, receiptPath: `/api/receipt/${settled.txHash}` };
}));

// JSON 404 for unknown API routes (agents parse JSON, not HTML).
app.use("/api", (req, res) => res.status(404).json({ error: `Unknown API route: ${req.method} ${req.path}` }));
// JSON error handler: malformed JSON / oversized bodies must not leak
// Express HTML error pages (or stack traces in development).
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status ?? err.statusCode ?? 400;
  const msg = err.type === "entity.too.large" ? "Request body too large (max 64kb)"
    : err instanceof SyntaxError ? "Malformed JSON body"
    : "Bad request";
  res.status(status).json({ error: msg });
});

export default app;

// Listen only when run directly (node src/server.js), so the app can
// also be imported by serverless wrappers. PORT comes from the host
// (Render/Railway/Fly inject it); bind 0.0.0.0 for containers.
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  const port = process.env.PORT ?? 3000;
  app.listen(port, "0.0.0.0", () =>
    console.log(`VaultWork v7 on http://0.0.0.0:${port} (Stellar testnet, USDC mode: ${usdc.mode})`));
}
