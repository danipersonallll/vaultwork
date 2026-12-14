// v6 live proof: REAL WALLET AS CLIENT + evidence anchoring, on testnet.
//
// A locally generated keypair plays the Freighter wallet: it is funded
// via POST /api/wallet/fund, the server builds ONE atomic
// create+lockdown+fund escrow tx pre-signed by the escrow master key,
// the "wallet" co-signs locally (exactly what Freighter does on-device),
// and the signed XDR is submitted. Then: proof link shows the lock, a
// wallet-only release attempt is rejected by the ledger, delivery
// evidence is anchored on-chain and read back, 60 XLM releases with
// wallet+freelancer, 40 XLM refunds with wallet+arbiter, proof settles,
// receipt digest verifies. Also proves the wallet USDC path: trustline
// XDR signed by the wallet + demo issue + wallet-locked USDC escrow.
//
// Usage: VAULTWORK_API=https://vaultwork-delta.vercel.app node scripts/smoke-v6.js
// Default boots the local server on an ephemeral port (USDC_ISSUER=demo).
import { Keypair, Networks, Transaction } from "@stellar/stellar-sdk";

let base = process.env.VAULTWORK_API;
let server = null;
if (!base) {
  process.env.USDC_ISSUER = "demo";
  const { default: app } = await import("../src/server.js");
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
}
console.log("API:", base);

async function api(path, body, expectFail = false) {
  const r = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok && !expectFail) throw new Error(`${path} HTTP ${r.status}: ${JSON.stringify(data)}`);
  return { status: r.status, data };
}
const sign = (xdr, kp) => {
  const tx = new Transaction(xdr, Networks.TESTNET);
  tx.sign(kp);
  return tx.toXDR();
};
const assert = (cond, msg) => { if (!cond) throw new Error("ASSERT: " + msg); console.log("  ok:", msg); };

// Parties: freelancer + arbiter are demo accounts; client is the wallet.
const freelancer = (await api("/api/accounts", {})).data;
const arbiter = (await api("/api/accounts", {})).data;
const wallet = Keypair.random();
const funded = (await api("/api/wallet/fund", { publicKey: wallet.publicKey() })).data;
console.log("wallet (client):", wallet.publicKey(), "balanceXLM:", funded.balanceXLM);
assert(Number(funded.balanceXLM) >= 1000, "wallet funded by Friendbot");

// 1. Atomic wallet-client escrow: 100 XLM.
const built = (await api("/api/wallet/escrow/build", {
  client: wallet.publicKey(), freelancer: freelancer.publicKey,
  arbiter: arbiter.publicKey, amount: "100", asset: "XLM",
})).data;
console.log("escrow account:", built.escrowAccount);
const lockTx = (await api("/api/tx/submit", { signedXdr: sign(built.xdr, wallet) })).data;
console.log("lock tx:", lockTx.txHash);
const proof1 = (await api(`/api/proof/${built.escrowAccount}`)).data;
assert(proof1.status === "locked" && proof1.locked?.[0]?.amount === "100.0000000",
  `proof shows 100 XLM locked (got ${JSON.stringify(proof1.locked)})`);

// 2. Wallet alone cannot release (1 of 2 signatures).
const soloBuild = (await api(`/api/escrows/multisig/${built.escrowAccount}/release/build`, {
  destination: wallet.publicKey(), amount: "100", asset: "XLM",
})).data;
const solo = await api("/api/tx/submit", { signedXdr: sign(soloBuild.xdr, wallet) }, true);
assert(solo.status === 400 && /tx_bad_auth/.test(solo.data.error ?? ""),
  `solo wallet release rejected (${solo.data.error})`);

// 3. Evidence anchoring: freelancer anchors delivery fingerprint.
const evidence = "delivered landing-page-v1.zip sha256:9f2c… approved in chat 2026-12-14";
const anchored = (await api("/api/evidence", {
  secret: freelancer.secret, escrowId: built.escrowAccount, evidence,
})).data;
console.log("evidence tx:", anchored.txHash, "hash:", anchored.evidenceHash);
const readBack = (await api(`/api/evidence/${freelancer.publicKey}`)).data;
assert(readBack.evidenceHash === anchored.evidenceHash, "evidence hash read back from ledger data entry");

// 4. Release 60: wallet (client) + freelancer co-sign.
const relBuild = (await api(`/api/escrows/multisig/${built.escrowAccount}/release/build`, {
  destination: freelancer.publicKey, amount: "60", asset: "XLM",
})).data;
const relTx = (await api("/api/tx/submit", {
  signedXdr: sign(relBuild.xdr, wallet), coSignerSecret: freelancer.secret,
})).data;
console.log("release 60 tx:", relTx.txHash);
const receipt = (await api(`/api/receipt/${relTx.txHash}`)).data.receipt;
assert(receipt?.digest && receipt.payments?.[0]?.amount === "60.0000000", "reputation receipt for wallet release");

// 5. Refund 40: wallet (client) + arbiter co-sign.
const refBuild = (await api(`/api/escrows/multisig/${built.escrowAccount}/release/build`, {
  destination: wallet.publicKey(), amount: "40", asset: "XLM",
})).data;
const refTx = (await api("/api/tx/submit", {
  signedXdr: sign(refBuild.xdr, wallet), coSignerSecret: arbiter.secret,
})).data;
console.log("refund 40 tx:", refTx.txHash);
const proof2 = (await api(`/api/proof/${built.escrowAccount}`)).data;
assert(proof2.status === "settled", `proof settled after 60+40 (got ${proof2.status})`);

// 6. Wallet USDC path: trustline XDR signed by wallet, demo issue, lock.
const tlBuild = (await api("/api/tx/trustline/build", { source: wallet.publicKey(), asset: "USDC" })).data;
const tlTx = (await api("/api/tx/submit", { signedXdr: sign(tlBuild.xdr, wallet) })).data;
console.log("wallet USDC trustline tx:", tlTx.txHash);
await api("/api/faucet/usdc", { secret: freelancer.secret, publicKey: freelancer.publicKey, amount: "1" });
const issued = (await api("/api/wallet/usdc/issue", { publicKey: wallet.publicKey(), amount: "1000" })).data;
console.log("wallet demo USDC issue tx:", issued.issueTx);
const builtUsdc = (await api("/api/wallet/escrow/build", {
  client: wallet.publicKey(), freelancer: freelancer.publicKey,
  arbiter: arbiter.publicKey, amount: "250", asset: "USDC",
})).data;
const lockUsdcTx = (await api("/api/tx/submit", { signedXdr: sign(builtUsdc.xdr, wallet) })).data;
console.log("wallet USDC escrow:", builtUsdc.escrowAccount, "lock tx:", lockUsdcTx.txHash);
const proof3 = (await api(`/api/proof/${builtUsdc.escrowAccount}`)).data;
assert(proof3.locked?.[0]?.amount === "250.0000000" && proof3.locked?.[0]?.asset === "USDC",
  `proof shows 250 USDC locked by wallet (got ${JSON.stringify(proof3.locked)})`);

console.log("\nSMOKE V6 PASS — wallet-as-client + evidence anchoring proven on testnet");
console.log(JSON.stringify({
  wallet: wallet.publicKey(), escrowXlm: built.escrowAccount, lockTx: lockTx.txHash,
  evidenceTx: anchored.txHash, evidenceHash: anchored.evidenceHash,
  releaseTx: relTx.txHash, refundTx: refTx.txHash,
  escrowUsdc: builtUsdc.escrowAccount, lockUsdcTx: lockUsdcTx.txHash,
}, null, 2));
server?.close();
process.exit(0);
