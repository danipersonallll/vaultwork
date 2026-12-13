// Live testnet smoke v2: approval mode (2-of-3 multisig) + USDC + milestones.
//  1. Multisig XLM escrow: 1-signature release must be REJECTED,
//     client+freelancer early release works, milestone partial releases,
//     client+arbiter refund of the remainder.
//  2. Multisig USDC escrow (demo USD asset): trustlines, issue, lock,
//     freelancer+arbiter dispute release.
//  3. Time-lock USDC escrow: claimable balance in USDC, freelancer claims.
// Prints JSON with accounts + tx hashes (recorded in DEMO.md).
import {
  addTrustline, claimEscrow, createEscrow, createFundedAccount,
  getBalances, issueDemoUsd,
} from "../src/escrow.js";
import {
  createMultisigEscrow, getMultisigEscrow, releaseMultisig,
} from "../src/multisig.js";
import { splitMilestones } from "../src/assets.js";

const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const now = () => Math.floor(Date.now() / 1000);
const out = { network: "testnet", run: "v2", startedAt: new Date().toISOString() };

console.log("Funding client + freelancer + arbiter + demo USD issuer…");
const [client, freelancer, arbiter, issuer] = await Promise.all([
  createFundedAccount(), createFundedAccount(),
  createFundedAccount(), createFundedAccount(),
]);
out.accounts = {
  client: client.publicKey, freelancer: freelancer.publicKey,
  arbiter: arbiter.publicKey, demoUsdIssuer: issuer.publicKey,
};
const usdc = { code: "USDC", issuer: issuer.publicKey };
out.usdcAsset = usdc;

// --- 1. Approval mode, XLM, milestones 50/30/20 of 100 ---
console.log("\n[1] Multisig XLM escrow 100 XLM…");
const ms = await createMultisigEscrow({
  clientSecret: client.secret, freelancer: freelancer.publicKey,
  arbiter: arbiter.publicKey, amount: "100",
});
out.multisigXlm = { escrowAccount: ms.escrowAccount, createTx: ms.createTx, setupTx: ms.setupTx };
console.log("escrow account", ms.escrowAccount);
console.log("status:", JSON.stringify(await getMultisigEscrow(ms.escrowAccount)));

try {
  await releaseMultisig({
    escrowAccount: ms.escrowAccount, signerSecrets: [client.secret],
    destination: client.publicKey, amount: "100",
  });
  out.singleSignerRejected = false;
  console.log("!! single-signer release unexpectedly succeeded");
} catch (e) {
  out.singleSignerRejected = true;
  console.log("Single-signer release correctly rejected:", e.message.slice(0, 120));
}

const milestones = splitMilestones("100", [50, 30, 20]);
out.multisigXlm.milestones = milestones;
const m1 = await releaseMultisig({
  escrowAccount: ms.escrowAccount,
  signerSecrets: [client.secret, freelancer.secret],
  destination: freelancer.publicKey, amount: milestones[0],
});
out.multisigXlm.milestone1Tx = m1.txHash;
console.log(`Milestone 1 (${milestones[0]} XLM) early-released client+freelancer`, m1.txHash);

const m2 = await releaseMultisig({
  escrowAccount: ms.escrowAccount,
  signerSecrets: [client.secret, freelancer.secret],
  destination: freelancer.publicKey, amount: milestones[1],
});
out.multisigXlm.milestone2Tx = m2.txHash;
console.log(`Milestone 2 (${milestones[1]} XLM) released`, m2.txHash);

// Last milestone disputed -> arbiter sides with client, refund.
const refund = await releaseMultisig({
  escrowAccount: ms.escrowAccount,
  signerSecrets: [client.secret, arbiter.secret],
  destination: client.publicKey, amount: milestones[2],
});
out.multisigXlm.refundTx = refund.txHash;
console.log(`Milestone 3 (${milestones[2]} XLM) refunded client+arbiter`, refund.txHash);
console.log("escrow after:", JSON.stringify((await getMultisigEscrow(ms.escrowAccount)).balances));

// --- 2. Approval mode, USDC ---
console.log("\n[2] Multisig USDC escrow 250 USDC…");
await addTrustline({ secret: client.secret, asset: usdc });
await addTrustline({ secret: freelancer.secret, asset: usdc });
const issued = await issueDemoUsd({
  issuerSecret: issuer.secret, destination: client.publicKey, amount: "1000",
});
out.usdcIssueTx = issued.txHash;
const msUsd = await createMultisigEscrow({
  clientSecret: client.secret, freelancer: freelancer.publicKey,
  arbiter: arbiter.publicKey, amount: "250", asset: usdc,
});
out.multisigUsdc = {
  escrowAccount: msUsd.escrowAccount, createTx: msUsd.createTx,
  setupTx: msUsd.setupTx, fundTx: msUsd.fundTx,
};
console.log("escrow account", msUsd.escrowAccount);
const dispute = await releaseMultisig({
  escrowAccount: msUsd.escrowAccount,
  signerSecrets: [freelancer.secret, arbiter.secret],
  destination: freelancer.publicKey, amount: "250", asset: usdc,
});
out.multisigUsdc.disputeReleaseTx = dispute.txHash;
console.log("Dispute release freelancer+arbiter 250 USDC", dispute.txHash);

// --- 3. Time-lock mode, USDC ---
console.log("\n[3] Time-lock USDC escrow 75 USDC…");
const tl = await createEscrow({
  clientSecret: client.secret, freelancer: freelancer.publicKey,
  amount: "75", asset: usdc, releaseAt: now() + 12, reclaimAt: now() + 12 + 3600,
});
out.timelockUsdc = { balanceId: tl.balanceId, createTx: tl.txHash };
console.log("created", tl.balanceId, tl.txHash);
console.log("Waiting for unlock…");
await sleep(16);
const claim = await claimEscrow({ secret: freelancer.secret, balanceId: tl.balanceId });
out.timelockUsdc.claimTx = claim.txHash;
console.log("Freelancer claimed 75 USDC", claim.txHash);

out.finalBalances = {
  client: await getBalances(client.publicKey),
  freelancer: await getBalances(freelancer.publicKey),
};
console.log("\n" + JSON.stringify(out, null, 2));
