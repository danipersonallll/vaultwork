// Live testnet smoke: full lifecycle with real transactions.
//  1. Escrow A: freelancer claims inside the window (happy path).
//  2. Escrow B: freelancer never claims; client reclaims after window.
//  3. Negative checks: early claim and early reclaim must be rejected.
// Prints JSON with accounts + tx hashes (also written to DEMO.md by hand).
import {
  claimEscrow, createEscrow, createFundedAccount, getBalance, getEscrow,
} from "../src/escrow.js";

const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const now = () => Math.floor(Date.now() / 1000);
const out = { network: "testnet", startedAt: new Date().toISOString() };

console.log("Funding client + freelancer via Friendbot…");
const client = await createFundedAccount();
const freelancer = await createFundedAccount();
out.client = client.publicKey;
out.freelancer = freelancer.publicKey;
console.log("client    ", client.publicKey);
console.log("freelancer", freelancer.publicKey);

// --- Escrow A: claim path (unlock in 15s, 1h window) ---
const a = await createEscrow({
  clientSecret: client.secret, freelancer: freelancer.publicKey, amount: "25",
  releaseAt: now() + 15, reclaimAt: now() + 15 + 3600,
});
out.escrowA = { balanceId: a.balanceId, createTx: a.txHash, amount: "25" };
console.log("Escrow A created", a.balanceId, a.txHash);

try {
  await claimEscrow({ secret: freelancer.secret, balanceId: a.balanceId });
  out.earlyClaimRejected = false;
  console.log("!! early claim unexpectedly succeeded");
} catch {
  out.earlyClaimRejected = true;
  console.log("Early claim correctly rejected by ledger predicates");
}

console.log("Waiting for unlock…");
await sleep(20);
const claim = await claimEscrow({ secret: freelancer.secret, balanceId: a.balanceId });
out.escrowA.claimTx = claim.txHash;
console.log("Escrow A claimed by freelancer", claim.txHash);
console.log("Escrow A status after claim:", await getEscrow(a.balanceId));

// --- Escrow B: reclaim path (unlock in 10s, 20s window, then reclaim) ---
const b = await createEscrow({
  clientSecret: client.secret, freelancer: freelancer.publicKey, amount: "40",
  releaseAt: now() + 10, reclaimAt: now() + 30,
});
out.escrowB = { balanceId: b.balanceId, createTx: b.txHash, amount: "40" };
console.log("Escrow B created", b.balanceId, b.txHash);

try {
  await claimEscrow({ secret: client.secret, balanceId: b.balanceId });
  out.earlyReclaimRejected = false;
  console.log("!! early reclaim unexpectedly succeeded");
} catch {
  out.earlyReclaimRejected = true;
  console.log("Early reclaim correctly rejected by ledger predicates");
}

console.log("Waiting for window to close (freelancer ghosts)…");
await sleep(35);
const reclaim = await claimEscrow({ secret: client.secret, balanceId: b.balanceId });
out.escrowB.reclaimTx = reclaim.txHash;
console.log("Escrow B reclaimed by client", reclaim.txHash);

out.balances = {
  client: await getBalance(client.publicKey),
  freelancer: await getBalance(freelancer.publicKey),
};
console.log(JSON.stringify(out, null, 2));
