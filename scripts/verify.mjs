// One-command judge verification: checks the live demo + on-chain state
// end-to-end (read-only; sends no transaction).
//   npm run verify
//   VAULTWORK_API=http://localhost:3000 npm run verify
const base = (process.env.VAULTWORK_API ?? "https://vaultwork-delta.vercel.app").replace(/\/$/, "");
let failures = 0;
const check = (name, cond, detail = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
  if (!cond) failures++;
};
const get = async (path) => {
  const r = await fetch(base + path, { signal: AbortSignal.timeout(30_000) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};

console.log("Verifying", base, "\n");
const health = await get("/api/health");
check("health", health.body.ok === true, `version ${health.body.version}, modes ${health.body.modes?.join("/")}`);
check("wallet-client + evidence features advertised",
  health.body.features?.includes("wallet-client-escrow") &&
  health.body.features?.includes("evidence-anchoring"));

const contract = await get("/api/contract");
check("Soroban escrow contract live", contract.status === 200 && !!contract.body.contractId,
  contract.body.contractId);

const s1 = await get("/api/stream");
await new Promise((r) => setTimeout(r, 6500));
const s2 = await get("/api/stream");
check("streaming contract vesting ticks",
  Number(s2.body.vested) > Number(s1.body.vested),
  `${s1.body.vested} -> ${s2.body.vested} XLM vested`);

const fx = await get("/api/fx?amount=100");
check("live FX quote", Number(fx.body.usdc) > 0, `100 XLM ≈ ${fx.body.usdc} USDC ≈ Rp${fx.body.idrEstimate?.toLocaleString("id-ID")}`);

const agent = await get("/api/agent/last");
check("recorded agent-hire run", agent.body.recorded === true,
  `escrow ${agent.body.escrowAccount?.slice(0, 12)}… release tx ${agent.body.releaseTx?.slice(0, 12)}…`);

// Proof-of-funds on the recorded agent escrow: a real settled 2-of-3
// escrow read live from Horizon (not a synthetic 400-is-fine check).
const proof = await get(`/api/proof/${agent.body.escrowAccount}`);
check("proof-of-funds reads settled escrow live",
  proof.status === 200 && proof.body.status === "settled" &&
  proof.body.thresholds?.med_threshold === 2,
  `status ${proof.body.status}, rule: ${proof.body.rule ?? "?"}`);

const bad = await get("/api/evidence/not-a-key");
check("validation errors are JSON, not HTML", bad.status === 400 && typeof bad.body.error === "string");

const home = await fetch(base + "/", { signal: AbortSignal.timeout(30_000) }).then((r) => r.text());
check("demo UI serves", home.includes("VaultWork") && home.includes("walletLock"));

console.log(failures ? `\n${failures} check(s) FAILED` : "\nALL CHECKS PASS — live demo + contracts verified");
process.exit(failures ? 1 : 0);
