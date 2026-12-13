import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@stellar/stellar-sdk";
import { describeAsset, resolveAsset, splitMilestones } from "../src/assets.js";
import { escrowReserveXlm, validateParties } from "../src/multisig.js";

const issuer = Keypair.random().publicKey();

test("resolveAsset: XLM native by default", () => {
  assert.equal(resolveAsset(undefined).isNative(), true);
  assert.equal(resolveAsset("XLM").isNative(), true);
  assert.deepEqual(describeAsset(resolveAsset("XLM")), { code: "XLM", issuer: null });
});

test("resolveAsset: USDC object and CODE:ISSUER string", () => {
  const a = resolveAsset({ code: "USDC", issuer });
  assert.equal(a.getCode(), "USDC");
  assert.equal(a.getIssuer(), issuer);
  const b = resolveAsset(`USDC:${issuer}`);
  assert.equal(b.getIssuer(), issuer);
  assert.deepEqual(describeAsset(a), { code: "USDC", issuer });
});

test("resolveAsset rejects junk", () => {
  assert.throws(() => resolveAsset("USDC"));
  assert.throws(() => resolveAsset({ code: "USDC", issuer: "GARBAGE" }));
  assert.throws(() => resolveAsset({ code: "bad code!", issuer }));
});

test("splitMilestones sums exactly to total, dust in last part", () => {
  assert.deepEqual(splitMilestones("100", [50, 50]), ["50", "50"]);
  assert.deepEqual(splitMilestones("100", [30, 30, 40]), ["30", "30", "40"]);
  const parts = splitMilestones("10", [33.33, 33.33, 33.34]);
  const sum = parts.reduce((a, p) => a + Number(p), 0);
  assert.ok(Math.abs(sum - 10) < 1e-9, parts.join(","));
  assert.deepEqual(splitMilestones("25.5", [100]), ["25.5"]);
});

test("splitMilestones rejects bad splits", () => {
  assert.throws(() => splitMilestones("100", [50, 40]));
  assert.throws(() => splitMilestones("100", []));
  assert.throws(() => splitMilestones("100", [0, 100]));
  assert.throws(() => splitMilestones("0", [100]));
});

test("validateParties needs three distinct valid accounts", () => {
  const [a, b, c] = [0, 0, 0].map(() => Keypair.random().publicKey());
  assert.deepEqual(validateParties({ client: a, freelancer: b, arbiter: c }),
    { client: a, freelancer: b, arbiter: c });
  assert.throws(() => validateParties({ client: a, freelancer: a, arbiter: c }));
  assert.throws(() => validateParties({ client: a, freelancer: b, arbiter: "GARBAGE" }));
});

test("escrow reserve covers account + signers (+ trustline for USD)", () => {
  assert.equal(escrowReserveXlm(resolveAsset("XLM")), "3");
  assert.equal(escrowReserveXlm(resolveAsset({ code: "USDC", issuer })), "3.5");
});
