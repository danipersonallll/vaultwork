import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Keypair, Operation, Transaction, Networks } from "@stellar/stellar-sdk";
import {
  CIRCLE_TESTNET_USDC_ISSUER,
  resolveUsdcConfig,
} from "../src/assets.js";
import { addSignature, buildTxXdr } from "../src/escrow.js";
import { buildReceipt, classifyEscrowId, proofLinkPath } from "../src/proof.js";

test("resolveUsdcConfig defaults to Circle testnet USDC", () => {
  for (const env of [{}, { USDC_ISSUER: "circle" }, { USDC_ISSUER: " Circle " }]) {
    const c = resolveUsdcConfig(env);
    assert.equal(c.mode, "circle");
    assert.deepEqual(c.asset, { code: "USDC", issuer: CIRCLE_TESTNET_USDC_ISSUER });
    assert.match(c.faucetUrl, /faucet\.circle\.com/);
  }
});

test("resolveUsdcConfig demo + custom issuer, rejects junk", () => {
  assert.equal(resolveUsdcConfig({ USDC_ISSUER: "demo" }).mode, "demo");
  const issuer = Keypair.random().publicKey();
  const c = resolveUsdcConfig({ USDC_ISSUER: issuer });
  assert.equal(c.mode, "custom");
  assert.equal(c.asset.issuer, issuer);
  assert.throws(() => resolveUsdcConfig({ USDC_ISSUER: "GARBAGE" }));
});

test("classifyEscrowId: balance id vs escrow account vs junk", () => {
  const balanceId = "ab".repeat(36);
  assert.deepEqual(classifyEscrowId(balanceId), { mode: "time-lock", id: balanceId });
  const account = Keypair.random().publicKey();
  assert.deepEqual(classifyEscrowId(account), { mode: "approval", id: account });
  assert.equal(proofLinkPath(account), `/?escrow=${account}`);
  assert.throws(() => classifyEscrowId("nope"));
  assert.throws(() => classifyEscrowId(""));
});

test("unsigned XDR parses, memo survives, signatures accumulate", async () => {
  const { Asset } = await import("@stellar/stellar-sdk");
  const escrow = Keypair.random();
  const client = Keypair.random();
  const freelancer = Keypair.random();
  const unsigned = buildTxXdr({
    source: escrow.publicKey(),
    sequence: "999",
    operations: Operation.payment({
      destination: freelancer.publicKey(), asset: Asset.native(), amount: "50",
    }),
    memo: "VaultWork release",
  });
  const tx0 = new Transaction(unsigned, Networks.TESTNET);
  assert.equal(tx0.signatures.length, 0);
  assert.equal(Buffer.from(tx0.memo.value).toString(), "VaultWork release");
  const one = addSignature(unsigned, client.secret());
  assert.equal(new Transaction(one, Networks.TESTNET).signatures.length, 1);
  const two = addSignature(one, freelancer.secret());
  assert.equal(new Transaction(two, Networks.TESTNET).signatures.length, 2);
});

test("buildReceipt: payments extracted, digest stable + verifiable", () => {
  const fixture = {
    tx: {
      hash: "a".repeat(64), ledger: 123456, created_at: "2026-12-13T00:00:00Z",
      source_account: "GESCROW", memo: "VaultWork release", successful: true,
    },
    operations: [
      { type: "payment", from: "GESCROW", to: "GFREELANCER", amount: "125.0000000",
        asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: "GISSUER" },
      { type: "set_options", source_account: "GESCROW" },
    ],
  };
  const r1 = buildReceipt(fixture);
  const r2 = buildReceipt(fixture);
  assert.equal(r1.digest, r2.digest);
  assert.match(r1.digest, /^[0-9a-f]{64}$/);
  assert.equal(r1.payments.length, 1);
  assert.equal(r1.payments[0].asset, "USDC:GISSUER");
  assert.equal(r1.payments[0].to, "GFREELANCER");
  assert.match(r1.explorer, /stellar\.expert/);
  assert.throws(() => buildReceipt({ tx: null, operations: [] }));
});

test("deploy configs present and sane", () => {
  const root = new URL("..", import.meta.url).pathname;
  assert.ok(existsSync(`${root}render.yaml`));
  assert.ok(existsSync(`${root}Dockerfile`));
  const render = readFileSync(`${root}render.yaml`, "utf8");
  assert.match(render, /healthCheckPath: \/api\/health/);
  assert.match(render, /startCommand: npm start/);
  const docker = readFileSync(`${root}Dockerfile`, "utf8");
  assert.match(docker, /npm ci --omit=dev/);
  assert.match(docker, /EXPOSE 3000/);
});
