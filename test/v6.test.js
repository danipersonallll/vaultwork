// v6: wallet-as-client escrow build + evidence anchoring (offline,
// stub Horizon). The live proof is scripts/smoke-v6.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { Keypair, Networks, Transaction } from "@stellar/stellar-sdk";
import {
  buildEvidenceTxXdr, buildWalletEscrowTx, evidenceHash,
} from "../src/wallet.js";

const client = Keypair.random();
const freelancer = Keypair.random();
const arbiter = Keypair.random();

function stubHorizon(balances) {
  const server = http.createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({
      sequence: "12345",
      balances: balances.map(([code, balance, issuer]) => code === "XLM"
        ? { asset_type: "native", balance }
        : { asset_type: "credit_alphanum4", asset_code: code, asset_issuer: issuer, balance }),
      data: {},
    }));
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () =>
    resolve({ server, url: `http://127.0.0.1:${server.address().port}` })));
}

test("wallet escrow build: atomic create+lockdown, escrow pre-signed, wallet co-signs", async () => {
  const { server, url } = await stubHorizon([["XLM", "10000"]]);
  try {
    const built = await buildWalletEscrowTx({
      client: client.publicKey(), freelancer: freelancer.publicKey(),
      arbiter: arbiter.publicKey(), amount: "100", asset: "XLM", horizonUrl: url,
    });
    assert.equal(built.parties.client, client.publicKey());
    const tx = new Transaction(built.xdr, Networks.TESTNET);
    assert.equal(tx.source, client.publicKey());
    assert.equal(tx.signatures.length, 1, "only escrow master pre-signature");
    const ops = tx.operations;
    assert.equal(ops[0].type, "createAccount");
    assert.equal(ops[0].destination, built.escrowAccount);
    assert.equal(ops[0].startingBalance, "103.0000000"); // 100 + 3 reserve
    const signerOps = ops.filter((o) => o.type === "setOptions" && o.signer);
    assert.deepEqual(
      signerOps.map((o) => o.signer.ed25519PublicKey).sort(),
      [client.publicKey(), freelancer.publicKey(), arbiter.publicKey()].sort());
    assert.ok(signerOps.every((o) => o.source === built.escrowAccount && o.signer.weight === 1));
    const lock = ops.find((o) => o.type === "setOptions" && o.masterWeight === 0);
    assert.ok(lock && lock.lowThreshold === 2 && lock.medThreshold === 2 && lock.highThreshold === 2);
    tx.sign(client);
    assert.equal(tx.signatures.length, 2, "wallet signature completes it");
  } finally { server.close(); }
});

test("wallet escrow build: USDC adds trustline + payment ops", async () => {
  const issuer = Keypair.random();
  const { server, url } = await stubHorizon([["XLM", "10000"], ["USDC", "500", issuer.publicKey()]]);
  try {
    const built = await buildWalletEscrowTx({
      client: client.publicKey(), freelancer: freelancer.publicKey(),
      arbiter: arbiter.publicKey(), amount: "250",
      asset: { code: "USDC", issuer: issuer.publicKey() }, horizonUrl: url,
    });
    const tx = new Transaction(built.xdr, Networks.TESTNET);
    assert.ok(tx.operations.some((o) => o.type === "changeTrust" && o.source === built.escrowAccount));
    const pay = tx.operations.find((o) => o.type === "payment");
    assert.equal(pay.destination, built.escrowAccount);
    assert.equal(pay.amount, "250.0000000");
    assert.equal(tx.operations[0].startingBalance, "3.5000000"); // reserve only
  } finally { server.close(); }
});

test("wallet escrow build: preflight names low balance / missing trustline / duplicate parties", async () => {
  const issuer = Keypair.random();
  const low = await stubHorizon([["XLM", "10"]]);
  try {
    await assert.rejects(buildWalletEscrowTx({
      client: client.publicKey(), freelancer: freelancer.publicKey(),
      arbiter: arbiter.publicKey(), amount: "100", asset: "XLM", horizonUrl: low.url,
    }), /too low/);
    await assert.rejects(buildWalletEscrowTx({
      client: client.publicKey(), freelancer: freelancer.publicKey(),
      arbiter: arbiter.publicKey(), amount: "10",
      asset: { code: "USDC", issuer: issuer.publicKey() }, horizonUrl: low.url,
    }), /no trustline/);
    await assert.rejects(buildWalletEscrowTx({
      client: client.publicKey(), freelancer: client.publicKey(),
      arbiter: arbiter.publicKey(), amount: "10", asset: "XLM", horizonUrl: low.url,
    }), /three different/);
  } finally { low.server.close(); }
});

test("evidence hash is deterministic, escrow-bound, validated", () => {
  const a = evidenceHash({ escrowId: "GESCROW", evidence: "delivered v1.zip sha256:abc" });
  assert.equal(a, evidenceHash({ escrowId: "GESCROW", evidence: "delivered v1.zip sha256:abc" }));
  assert.notEqual(a, evidenceHash({ escrowId: "GOTHER", evidence: "delivered v1.zip sha256:abc" }));
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.throws(() => evidenceHash({ escrowId: "", evidence: "x" }), /escrowId/);
  assert.throws(() => evidenceHash({ escrowId: "G", evidence: "" }), /evidence/);
  assert.throws(() => evidenceHash({ escrowId: "G", evidence: "x".repeat(2001) }), /evidence/);
});

test("evidence build XDR carries manageData hash", async () => {
  const { server, url } = await stubHorizon([["XLM", "100"]]);
  try {
    const built = await buildEvidenceTxXdr({
      source: freelancer.publicKey(), escrowId: "GESCROW",
      evidence: "delivered", horizonUrl: url,
    });
    const tx = new Transaction(built.xdr, Networks.TESTNET);
    assert.equal(tx.operations[0].type, "manageData");
    assert.equal(tx.operations[0].name, "vw-evidence");
    assert.equal(Buffer.from(tx.operations[0].value).toString(), built.evidenceHash);
  } finally { server.close(); }
});
