import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@stellar/stellar-sdk";
import { validateAmount, validateTiming } from "../src/escrow.js";
import { resolveAsset, splitMilestones } from "../src/assets.js";
import { isEscrowShape, lockedExcludingReserve } from "../src/proof.js";
import { validateQuoteAmount } from "../src/fx.js";

test("validateAmount rejects arrays/objects/NaN (was: array created escrow)", () => {
  for (const bad of [["0.0000001"], {}, null, undefined, NaN, Infinity, true]) {
    assert.throws(() => validateAmount(bad));
  }
  assert.equal(validateAmount(100.5), "100.5");
});

test("validateTiming caps the lock horizon at ~2 years", () => {
  const now = 1_800_000_000;
  assert.throws(() => validateTiming(now + 100_000_000_000, now + 100_000_000_100, now));
  assert.throws(() => validateTiming(now + 60, now + 3 * 365 * 24 * 3600, now));
});

test("resolveAsset never silently falls back to native XLM", () => {
  const issuer = Keypair.random().publicKey();
  assert.throws(() => resolveAsset("XLM:garbage"));
  assert.throws(() => resolveAsset({ code: "XLM", issuer }));
  assert.throws(() => resolveAsset({ code: "USDC" })); // missing issuer named
  assert.throws(() => resolveAsset({ code: 123, issuer }));
  assert.throws(() => resolveAsset({ code: "usdc", issuer })); // lowercase surprise asset
  assert.throws(() => resolveAsset(42));
  assert.equal(resolveAsset("XLM").isNative(), true);
  assert.equal(resolveAsset({ code: "USDC", issuer }).getCode(), "USDC");
});

test("splitMilestones is stroop-exact and rejects zero parts", () => {
  assert.deepEqual(splitMilestones("100", [50, 30, 20]), ["50", "30", "20"]);
  assert.deepEqual(splitMilestones("0.0000010", [50, 50]), ["0.0000005", "0.0000005"]);
  assert.deepEqual(splitMilestones("33.33", [30, 70]), ["9.999", "23.331"]);
  const parts = splitMilestones("999999.9999999", [33, 33, 34]);
  const sum = parts.reduce((a, p) => a + Math.round(Number(p) * 1e7), 0);
  assert.equal(sum, 9999999999999);
  assert.throws(() => splitMilestones("0.0000001", [50, 50]));
});

test("lockedExcludingReserve: settled escrow reports nothing locked", () => {
  // USDC escrow after full release+refund: only reserve XLM remains.
  const settled = lockedExcludingReserve([
    { code: "USDC", issuer: "GISSUER", balance: "0.0000000" },
    { code: "XLM", issuer: null, balance: "3.4999300" },
  ]);
  assert.deepEqual(settled.locked, []);
  // USDC escrow live: USDC locked in full, XLM is reserve only.
  const live = lockedExcludingReserve([
    { code: "USDC", issuer: "GISSUER", balance: "100.0000000" },
    { code: "XLM", issuer: null, balance: "3.4999500" },
  ]);
  assert.deepEqual(live.locked, [{ amount: "100.0000000", asset: "USDC", issuer: "GISSUER" }]);
  // XLM escrow: amount above the 3 XLM reserve is the locked money.
  const xlm = lockedExcludingReserve([{ code: "XLM", issuer: null, balance: "103.0000000" }]);
  assert.deepEqual(xlm.locked, [{ amount: "100.0000000", asset: "XLM", issuer: null }]);
  const xlmSettled = lockedExcludingReserve([{ code: "XLM", issuer: null, balance: "2.9999000" }]);
  assert.deepEqual(xlmSettled.locked, []);
});

test("isEscrowShape recognizes only real 2-of-3 escrows", () => {
  const acct = Keypair.random().publicKey();
  const shape = {
    escrowAccount: acct,
    thresholds: { low_threshold: 2, med_threshold: 2, high_threshold: 2 },
    signers: [
      { key: acct, weight: 0 },
      { key: Keypair.random().publicKey(), weight: 1 },
      { key: Keypair.random().publicKey(), weight: 1 },
      { key: Keypair.random().publicKey(), weight: 1 },
    ],
  };
  assert.equal(isEscrowShape(shape), true);
  assert.equal(isEscrowShape({ ...shape, thresholds: { med_threshold: 0 } }), false);
  assert.equal(isEscrowShape({ escrowAccount: acct, thresholds: { med_threshold: 2 },
    signers: [{ key: acct, weight: 1 }] }), false);
  assert.equal(isEscrowShape(null), false);
});

test("validateQuoteAmount rejects dust and non-scalars", () => {
  assert.throws(() => validateQuoteAmount("0.0000001"));
  assert.throws(() => validateQuoteAmount(["5"]));
  assert.throws(() => validateQuoteAmount({}));
  assert.equal(validateQuoteAmount("1"), "1");
});

test("server returns JSON errors, never HTML", async (t) => {
  process.env.USDC_ISSUER = "demo";
  const { default: app } = await import("../src/server.js");
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const malformed = await fetch(`${base}/api/escrows`, {
    method: "POST", headers: { "content-type": "application/json" }, body: "{bad",
  });
  assert.equal(malformed.status, 400);
  assert.match(malformed.headers.get("content-type"), /application\/json/);
  assert.equal((await malformed.json()).error, "Malformed JSON body");

  const noBody = await fetch(`${base}/api/escrows`, { method: "POST" });
  assert.equal(noBody.status, 400);
  assert.match((await noBody.json()).error, /clientSecret/);

  const unknown = await fetch(`${base}/api/nope`);
  assert.equal(unknown.status, 404);
  assert.match((await unknown.json()).error, /Unknown API route/);

  const fxArray = await fetch(`${base}/api/fx?amount[]=5`);
  assert.equal(fxArray.status, 400);

  const health = await fetch(`${base}/api/health`);
  assert.equal(health.headers.get("x-powered-by"), null);
  assert.equal(health.headers.get("x-content-type-options"), "nosniff");
});
