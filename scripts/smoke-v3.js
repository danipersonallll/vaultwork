// VaultWork v3 live proof on Stellar testnet.
// Boots the real server (USDC_ISSUER=demo for clone-and-run), then over
// HTTP: config -> accounts -> demo USDC -> approval escrow -> proof link
// data -> wallet-sign release (XDR built by server, signed "in wallet"
// with a local keypair exactly as Freighter would, co-signed, submitted)
// -> reputation receipt -> time-lock escrow -> wallet-sign claim.
// Plus a real trustline to Circle's official testnet USDC issuer.
// Prints a JSON summary; hashes go into DEMO.md.

import { spawn } from "node:child_process";
import { Keypair, Networks, Transaction } from "@stellar/stellar-sdk";
import { CIRCLE_TESTNET_USDC_ISSUER } from "../src/assets.js";
import { addTrustline, createFundedAccount } from "../src/escrow.js";

const PORT = 3217;
const BASE = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(path, body) {
  const res = await fetch(BASE + path, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${path}: ${data.error}`);
  return data;
}
const signInWallet = (xdrEnvelope, secret) => {
  const tx = new Transaction(xdrEnvelope, Networks.TESTNET);
  tx.sign(Keypair.fromSecret(secret));
  return tx.toXDR();
};

const server = spawn("node", ["src/server.js"], {
  env: { ...process.env, PORT: String(PORT), USDC_ISSUER: "demo" },
  stdio: "ignore",
});
try {
  for (let i = 0; i < 30; i++) {
    try { if ((await api("/api/health")).ok) break; } catch { await sleep(500); }
  }
  const out = {};
  out.config = await api("/api/config");

  const client = await api("/api/accounts", {});
  const freelancer = await api("/api/accounts", {});
  const arbiter = await api("/api/accounts", {});
  out.accounts = { client: client.publicKey, freelancer: freelancer.publicKey, arbiter: arbiter.publicKey };

  const faucet = await api("/api/faucet/usdc",
    { secret: client.secret, publicKey: client.publicKey, amount: "1000" });
  await api("/api/faucet/usdc",
    { secret: freelancer.secret, publicKey: freelancer.publicKey, amount: "1" });
  out.demoUsdcAsset = faucet.asset;

  // Approval escrow 100 USDC + shareable proof
  const escrow = await api("/api/escrows/multisig", {
    clientSecret: client.secret, freelancer: freelancer.publicKey,
    arbiter: arbiter.publicKey, amount: "100", asset: faucet.asset,
  });
  out.approvalEscrow = escrow;
  out.proofBefore = await api(`/api/proof/${escrow.escrowAccount}`);

  // Wallet-sign release of a 60 USDC milestone: server builds XDR,
  // client signs "in Freighter", freelancer co-signs, server submits.
  const built = await api(`/api/escrows/multisig/${escrow.escrowAccount}/release/build`,
    { destination: freelancer.publicKey, amount: "60", asset: faucet.asset });
  const signed = signInWallet(built.xdr, client.secret);
  const released = await api("/api/tx/submit",
    { signedXdr: signed, coSignerSecret: freelancer.secret });
  out.walletReleaseTx = released.txHash;
  out.proofAfter = await api(`/api/proof/${escrow.escrowAccount}`);
  out.receipt = (await api(`/api/receipt/${released.txHash}`)).receipt;

  // Time-lock escrow 25 XLM, freelancer claims via wallet-sign path
  const now = Math.floor(Date.now() / 1000);
  const tl = await api("/api/escrows", {
    clientSecret: client.secret, freelancer: freelancer.publicKey,
    amount: "25", releaseAt: now + 8, graceSeconds: 3600,
  });
  out.timelockEscrow = tl;
  out.timelockProof = await api(`/api/proof/${tl.balanceId}`);
  await sleep(9000);
  const claimBuilt = await api("/api/tx/claim/build",
    { source: freelancer.publicKey, balanceId: tl.balanceId });
  const claimSigned = signInWallet(claimBuilt.xdr, freelancer.secret);
  const claimed = await api("/api/tx/submit", { signedXdr: claimSigned });
  out.walletClaimTx = claimed.txHash;
  out.claimReceipt = (await api(`/api/receipt/${claimed.txHash}`)).receipt;

  // Real trustline to Circle's official testnet USDC issuer
  const circleAcct = await createFundedAccount();
  const trust = await addTrustline({
    secret: circleAcct.secret,
    asset: { code: "USDC", issuer: CIRCLE_TESTNET_USDC_ISSUER },
  });
  out.circleTrustline = { account: circleAcct.publicKey, txHash: trust.txHash,
    issuer: CIRCLE_TESTNET_USDC_ISSUER };

  console.log(JSON.stringify(out, null, 2));
} finally {
  server.kill();
}
