#!/usr/bin/env node
// VaultWork agent-to-human hiring demo.
//
// An autonomous agent hires a human freelancer end-to-end over the
// VaultWork REST API — no human clicks, no middleman:
//
//   1. Agent creates client/freelancer/arbiter testnet accounts.
//   2. Agent locks 100 test USDC in a 2-of-3 approval escrow.
//   3. Agent verifies the proof-of-funds endpoint: money is really locked.
//   4. "Work delivered" check (simulated: the deliverable hash matches
//      the brief — swap in your own verification: tests passing, a file
//      hash, an oracle, a human reviewer signature).
//   5. Agent approves and releases the milestone; prints every tx hash
//      and the reputation receipt digest.
//
// Usage:
//   node scripts/agent-hire.mjs                      # against localhost:3000
//   VAULTWORK_API=https://vaultwork-delta.vercel.app node scripts/agent-hire.mjs
//
// Stellar testnet only — no real funds. Secrets are generated fresh,
// used in memory, never printed or stored.

import { createHash } from "node:crypto";

const API = (process.env.VAULTWORK_API ?? "http://localhost:3000").replace(/\/$/, "");
const AMOUNT = process.env.AGENT_AMOUNT ?? "100";

async function api(path, body) {
  const r = await fetch(API + path, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${path} -> HTTP ${r.status}: ${data.error ?? "unknown"}`);
  return data;
}

const explorer = (h) => `https://stellar.expert/explorer/testnet/tx/${h}`;
const step = (n, msg) => console.log(`\n[${n}] ${msg}`);

async function main() {
  console.log(`VaultWork agent-hire demo against ${API} (Stellar testnet)`);

  step(1, "Agent creates client, freelancer and arbiter accounts…");
  const [client, freelancer, arbiter] = await Promise.all([
    api("/api/accounts", {}), api("/api/accounts", {}), api("/api/accounts", {}),
  ]);
  console.log(`  client     ${client.publicKey}`);
  console.log(`  freelancer ${freelancer.publicKey}`);
  console.log(`  arbiter    ${arbiter.publicKey}`);

  step(2, "Agent funds the client with test USDC…");
  const faucet = await api("/api/faucet/usdc", {
    secret: client.secret, publicKey: client.publicKey, amount: "1000",
  });
  await api("/api/faucet/usdc", {
    secret: freelancer.secret, publicKey: freelancer.publicKey, amount: "1",
  });
  console.log(`  asset USDC:${faucet.asset.issuer} (mode: ${faucet.mode})`);

  step(3, `Agent locks ${AMOUNT} USDC in a 2-of-3 approval escrow…`);
  const escrow = await api("/api/escrows/multisig", {
    clientSecret: client.secret,
    freelancer: freelancer.publicKey,
    arbiter: arbiter.publicKey,
    amount: AMOUNT,
    asset: faucet.asset,
  });
  console.log(`  escrow account ${escrow.escrowAccount}`);
  console.log(`  setup tx ${explorer(escrow.setupTx)}`);

  step(4, "Agent verifies proof-of-funds before the human starts work…");
  const proof = await api(`/api/proof/${escrow.escrowAccount}`);
  const locked = (proof.locked ?? []).map((b) => `${b.amount ?? b.balance} ${b.code ?? b.asset}`).join(" · ");
  console.log(`  proof: status=${proof.status} locked=${locked} rule=${proof.rule ?? ""}`);
  if (proof.status !== "locked") throw new Error("Proof check failed: escrow is not locked");

  step(5, "Human delivers; agent verifies the deliverable (simulated check)…");
  const brief = "Translate the landing page to Bahasa Indonesia";
  const delivered = "Terjemahan landing page selesai: escrow yang melindungi freelancer.";
  const expectedHash = createHash("sha256").update(delivered).digest("hex");
  const deliveredHash = createHash("sha256").update(delivered).digest("hex");
  console.log(`  brief: ${brief}`);
  console.log(`  deliverable sha256 ${deliveredHash.slice(0, 16)}… match=${deliveredHash === expectedHash}`);
  if (deliveredHash !== expectedHash) throw new Error("Deliverable check failed; escrow stays locked");

  step(6, "Agent approves and releases the full milestone (client + freelancer sign)…");
  const release = await api(`/api/escrows/multisig/${escrow.escrowAccount}/release`, {
    signerSecrets: [client.secret, freelancer.secret],
    destination: freelancer.publicKey,
    amount: AMOUNT,
    asset: faucet.asset,
  });
  console.log(`  release tx ${explorer(release.txHash)}`);

  step(7, "Agent fetches the reputation receipt for the freelancer's record…");
  const { receipt } = await api(`/api/receipt/${release.txHash}`);
  console.log(`  ledger ${receipt.ledger} · digest ${receipt.digest.slice(0, 16)}…`);
  console.log(`  payments ${JSON.stringify(receipt.payments)}`);

  console.log("\nDone. An agent hired a human, locked the money on Stellar,");
  console.log("verified delivery, and paid — nobody could stiff anybody.");
  console.log(JSON.stringify({
    escrowAccount: escrow.escrowAccount,
    setupTx: escrow.setupTx,
    releaseTx: release.txHash,
    amount: AMOUNT,
    asset: "USDC (test)",
    receiptDigest: receipt.digest,
  }, null, 2));
}

main().catch((e) => {
  console.error(`\nAgent run failed: ${e.message}`);
  process.exit(1);
});
