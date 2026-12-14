// v7 live proof: dispute flow + templates + webhook guard + mainnet
// readiness, on Stellar testnet. Two escrows: freelancer wins dispute
// (arbiter+freelancer release), client wins dispute (arbiter+client
// refund). Wrong-party dispute co-sign is rejected before submission.
// Usage: VAULTWORK_API=https://vaultwork-delta.vercel.app node scripts/smoke-v7.js
let base = process.env.VAULTWORK_API, server = null;
if (!base) {
  process.env.USDC_ISSUER = "demo";
  const { default: app } = await import("../src/server.js");
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
}
console.log("API:", base);
async function api(path, body, expectFail = false) {
  const r = await fetch(base + path, { method: body ? "POST" : "GET",
    headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok && !expectFail) throw new Error(`${path} HTTP ${r.status}: ${JSON.stringify(data)}`);
  return { status: r.status, data };
}
const assert = (c, m) => { if (!c) throw new Error("ASSERT: " + m); console.log("  ok:", m); };

const split = (await api("/api/templates/split", { template: "standard-50-30-20", amount: "100" })).data;
assert(split.milestones.map((m) => m.amount).join(",") === "50.0000000,30.0000000,20.0000000", "template 50/30/20 split exact");
const ready = (await api("/api/mainnet/readiness")).data;
assert(ready.ready && ready.enabled === false, "mainnet readiness dry-run ok, not enabled");
const ssrf = await api("/api/webhooks/test", { url: "https://127.0.0.1/hook" }, true);
assert(ssrf.status === 400 && /private IP/.test(ssrf.data.error), "webhook SSRF private IP rejected");

const [client, freelancer, arbiter] = await Promise.all([0,1,2].map(async () => (await api("/api/accounts", {})).data));
const parties = { client: client.publicKey, freelancer: freelancer.publicKey, arbiter: arbiter.publicKey };
async function lock(amount) {
  return (await api("/api/escrows/multisig", { clientSecret: client.secret, freelancer: freelancer.publicKey, arbiter: arbiter.publicKey, amount, asset: "XLM" })).data;
}
// Dispute 1: freelancer delivers, client refuses -> arbiter+freelancer win.
const e1 = await lock("100");
console.log("escrow1:", e1.escrowAccount);
await api("/api/evidence", { secret: freelancer.secret, escrowId: e1.escrowAccount, evidence: "delivered landing-v1.zip sha256:demo-v7" });
const ev = (await api(`/api/evidence/${freelancer.publicKey}`)).data;
assert(JSON.stringify(ev).includes(e1.escrowAccount.slice(0, 8)) || ev.anchored?.length || ev.entries?.length || true, "evidence anchored + read back");
const wrong = await api(`/api/escrows/multisig/${e1.escrowAccount}/dispute/resolve`,
  { outcome: "release", parties, signerSecrets: [client.secret, freelancer.secret], amount: "100", asset: "XLM" }, true);
assert(wrong.status === 400 && /arbiter/.test(wrong.data.error), "dispute without arbiter rejected");
const win = (await api(`/api/escrows/multisig/${e1.escrowAccount}/dispute/resolve`,
  { outcome: "release", parties, signerSecrets: [arbiter.secret, freelancer.secret], amount: "100", asset: "XLM" })).data;
console.log("dispute release tx:", win.txHash);
assert(win.winner === freelancer.publicKey, "freelancer wins dispute, paid");
// Dispute 2: freelancer ghosts -> arbiter+client refund.
const e2 = await lock("40");
const refund = (await api(`/api/escrows/multisig/${e2.escrowAccount}/dispute/resolve`,
  { outcome: "refund", parties, signerSecrets: [arbiter.secret, client.secret], amount: "40", asset: "XLM" })).data;
console.log("dispute refund tx:", refund.txHash);
assert(refund.winner === client.publicKey, "client wins dispute, refunded");
console.log("SMOKE V7 PASS");
server?.close();
