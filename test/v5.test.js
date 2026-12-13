import { test } from "node:test";
import assert from "node:assert/strict";
import { computeVested, stroopsToDecimal } from "../src/streaming.js";
import { buildQuote, validateQuoteAmount } from "../src/fx.js";

test("computeVested mirrors contract linear vesting", () => {
  const base = { total: 1000n, startTime: 1000, endTime: 1100 };
  assert.equal(computeVested({ ...base, now: 999 }), 0n);
  assert.equal(computeVested({ ...base, now: 1000 }), 0n);
  assert.equal(computeVested({ ...base, now: 1025 }), 250n);
  assert.equal(computeVested({ ...base, now: 1050 }), 500n);
  assert.equal(computeVested({ ...base, now: 1100 }), 1000n);
  assert.equal(computeVested({ ...base, now: 99999 }), 1000n);
  // Integer floor: never a stroop more than time earned.
  assert.equal(
    computeVested({ total: 100n, startTime: 0, endTime: 3, now: 1 }),
    33n,
  );
  // Cancelled streams stay frozen forever.
  assert.equal(
    computeVested({ ...base, now: 99999, cancelled: true, frozenVested: 500n }),
    500n,
  );
});

test("stroopsToDecimal formats XLM amounts", () => {
  assert.equal(stroopsToDecimal(0n), "0");
  assert.equal(stroopsToDecimal(10_000_000n), "1");
  assert.equal(stroopsToDecimal(600_000_000n), "60");
  assert.equal(stroopsToDecimal(12_345_678n), "1.2345678");
  assert.equal(stroopsToDecimal(1n), "0.0000001");
  assert.equal(stroopsToDecimal("250000000"), "25");
});

test("buildQuote computes USDC and IDR numbers", () => {
  const q = buildQuote({
    amountXlm: "100",
    destinationUsdc: "12.3866840",
    usdIdr: 18391,
    idrDate: "2026-12-11",
  });
  assert.equal(q.usdc, 12.386684);
  assert.equal(q.usdcPerXlm, 0.1238668);
  assert.equal(q.idrEstimate, Math.round(12.386684 * 18391));
  assert.equal(q.idrPerXlm, Math.round(0.12386684 * 18391));
  const noIdr = buildQuote({ amountXlm: "10", destinationUsdc: "1.2", usdIdr: null });
  assert.equal(noIdr.idrEstimate, null);
});

test("validateQuoteAmount rejects junk", () => {
  assert.equal(validateQuoteAmount("100"), "100");
  assert.equal(validateQuoteAmount(undefined), "100");
  assert.throws(() => validateQuoteAmount("0"));
  assert.throws(() => validateQuoteAmount("-5"));
  assert.throws(() => validateQuoteAmount("abc"));
  assert.throws(() => validateQuoteAmount("2000000"));
});
