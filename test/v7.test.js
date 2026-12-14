import { test } from "node:test";
import assert from "node:assert/strict";
import { splitMilestones, templateSplit, validateDispute, mainnetReadiness, validateWebhookUrl } from "../src/v7.js";

test("templates split exactly in stroops", () => {
  const r = templateSplit("standard-50-30-20", "100");
  assert.deepEqual(r.milestones.map((m) => m.amount), ["50.0000000", "30.0000000", "20.0000000"]);
  const odd = splitMilestones("0.0000003", [34, 33, 33]);
  assert.equal(odd.reduce((a, m) => a + Number(m.amount), 0).toFixed(7), "0.0000003");
  assert.throws(() => splitMilestones("100", [50, 40]), /sum to 100/);
  assert.throws(() => templateSplit("nope", "100"), /unknown template/);
});
test("dispute winner guard", () => {
  const parties = { client: "C", freelancer: "F", arbiter: "A" };
  assert.equal(validateDispute({ outcome: "release", destination: "F", parties }).winner, "F");
  assert.throws(() => validateDispute({ outcome: "release", destination: "A", parties }), /must pay the freelancer/);
  assert.throws(() => validateDispute({ outcome: "refund", destination: "F", parties }), /must pay the client/);
});
test("mainnet readiness dry-run, not enabled", () => {
  const r = mainnetReadiness({});
  assert.equal(r.enabled, false); assert.equal(r.ready, true);
  assert.equal(mainnetReadiness({ VAULTWORK_MAINNET: "1" }).ready, false);
});
test("webhook SSRF guards", async () => {
  await assert.rejects(() => validateWebhookUrl("http://example.com/x"), /https/);
  await assert.rejects(() => validateWebhookUrl("https://127.0.0.1/x"), /private IP/);
  await assert.rejects(() => validateWebhookUrl("https://10.0.0.5/x"), /private IP/);
  await assert.rejects(() => validateWebhookUrl("https://localhost/x"), /public host/);
  await assert.rejects(() => validateWebhookUrl("https://user:pass@example.com/x"), /credentials/);
});
