import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@stellar/stellar-sdk";
import { buildClaimants, escrowPhase, validateAmount, validateTiming } from "../src/escrow.js";

const client = Keypair.random().publicKey();
const freelancer = Keypair.random().publicKey();
const releaseAt = 1_900_000_000;
const reclaimAt = releaseAt + 86_400;

test("validateAmount accepts sane amounts", () => {
  assert.equal(validateAmount("25"), "25");
  assert.equal(validateAmount("0.0000001"), "0.0000001");
  assert.equal(validateAmount(" 100.5 "), "100.5");
});

test("validateAmount rejects junk", () => {
  for (const bad of ["0", "-5", "abc", "1.12345678", "1e3", "", "1000001"]) {
    assert.throws(() => validateAmount(bad), undefined, bad);
  }
});

test("validateTiming enforces future release and grace window", () => {
  const now = 1_800_000_000;
  assert.deepEqual(validateTiming(now + 60, now + 120, now), {
    releaseAt: now + 60, reclaimAt: now + 120,
  });
  assert.throws(() => validateTiming(now - 1, now + 120, now));
  assert.throws(() => validateTiming(now + 120, now + 120, now));
  assert.throws(() => validateTiming(now + 120, now + 60, now));
});

test("buildClaimants encodes freelancer window and client reclaim", () => {
  const [f, c] = buildClaimants({ freelancer, client, releaseAt, reclaimAt });
  assert.equal(f.destination, freelancer);
  assert.deepEqual(JSON.parse(JSON.stringify(f.predicate)), {
    and: [
      { not: { before_absolute_time: String(releaseAt) } },
      { before_absolute_time: String(reclaimAt) },
    ],
  });
  assert.equal(c.destination, client);
  assert.deepEqual(JSON.parse(JSON.stringify(c.predicate)), {
    not: { before_absolute_time: String(reclaimAt) },
  });
});

test("buildClaimants rejects same party and bad addresses", () => {
  assert.throws(() => buildClaimants({ freelancer: client, client, releaseAt, reclaimAt }));
  assert.throws(() => buildClaimants({ freelancer: "GARBAGE", client, releaseAt, reclaimAt }));
});

test("escrowPhase walks locked -> claimable -> reclaimable", () => {
  const t = { releaseAt, reclaimAt };
  assert.equal(escrowPhase(t, releaseAt - 1), "locked");
  assert.equal(escrowPhase(t, releaseAt), "claimable");
  assert.equal(escrowPhase(t, reclaimAt - 1), "claimable");
  assert.equal(escrowPhase(t, reclaimAt), "reclaimable");
});
