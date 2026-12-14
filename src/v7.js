// VaultWork v7: milestone templates, dispute resolution guard,
// mainnet-readiness dry-run, SSRF-safe webhook delivery.
// Testnet only — mainnet config is validated, never enabled here.
import dns from "node:dns/promises";
import net from "node:net";

export const MILESTONE_TEMPLATES = [
  { id: "standard-50-30-20", label: "Standard 50 / 30 / 20", percents: [50, 30, 20] },
  { id: "deposit-30-70", label: "Deposit 30 / 70", percents: [30, 70] },
  { id: "equal-thirds", label: "Equal thirds", percents: [34, 33, 33] },
  { id: "four-stage", label: "Four stage 25 × 4", percents: [25, 25, 25, 25] },
];

// Split an amount by percents in stroops (7dp) so parts sum exactly.
export function splitMilestones(amount, percents) {
  const total = Math.round(Number(amount) * 1e7);
  if (!Number.isFinite(total) || total <= 0) throw new Error("amount must be above 0");
  if (!Array.isArray(percents) || percents.length < 1 || percents.length > 10)
    throw new Error("percents must be 1-10 numbers");
  if (percents.some((p) => typeof p !== "number" || !(p > 0) || p > 100))
    throw new Error("each percent must be above 0 and at most 100");
  const sum = percents.reduce((a, b) => a + b, 0);
  if (Math.abs(sum - 100) > 0.001) throw new Error(`percents must sum to 100 (got ${sum})`);
  let used = 0;
  return percents.map((p, i) => {
    const stroops = i === percents.length - 1 ? total - used : Math.floor((total * p) / 100);
    used += stroops;
    return { percent: p, amount: (stroops / 1e7).toFixed(7) };
  });
}

export function templateSplit(templateId, amount) {
  const t = MILESTONE_TEMPLATES.find((x) => x.id === templateId);
  if (!t) throw new Error(`unknown template: ${templateId}`);
  return { template: t.id, label: t.label, milestones: splitMilestones(amount, t.percents) };
}

// Dispute outcome guard: arbiter + one party settle; destination must
// be the winning party, never the arbiter or an outsider.
export function validateDispute({ outcome, destination, parties }) {
  if (!["release", "refund"].includes(outcome))
    throw new Error("outcome must be release (freelancer wins) or refund (client wins)");
  const winner = outcome === "release" ? parties?.freelancer : parties?.client;
  if (!winner) throw new Error("escrow parties unknown");
  if (destination !== winner)
    throw new Error(`dispute ${outcome} must pay the ${outcome === "release" ? "freelancer" : "client"}, not another address`);
  return { outcome, winner };
}

// Mainnet readiness: validate the exact config a mainnet deploy would
// use, without enabling it or sending any mainnet transaction.
export const MAINNET_CONFIG = {
  enabled: false,
  networkPassphrase: "Public Global Stellar Network ; September 2015",
  horizon: "https://horizon.stellar.org",
  sorobanRpc: "https://mainnet.sorobanrpc.com",
  // Circle USDC on Stellar mainnet (issuer published by Circle).
  usdc: { code: "USDC", issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN" },
};
export function mainnetReadiness(env = process.env) {
  const checks = [
    { name: "network passphrase is Stellar mainnet", ok: MAINNET_CONFIG.networkPassphrase.startsWith("Public Global") },
    { name: "horizon is https mainnet", ok: MAINNET_CONFIG.horizon === "https://horizon.stellar.org" },
    { name: "USDC issuer is a valid Stellar address shape", ok: /^G[A-Z2-7]{55}$/.test(MAINNET_CONFIG.usdc.issuer) },
    { name: "mainnet NOT enabled in this build (testnet only)", ok: MAINNET_CONFIG.enabled === false && env.VAULTWORK_MAINNET !== "1" },
    { name: "no mainnet secret configured", ok: !env.VAULTWORK_MAINNET_SECRET },
  ];
  return {
    ready: checks.every((c) => c.ok), enabled: false,
    note: "Dry-run validation only. No mainnet transaction is sent; flipping enabled requires audited contracts, real arbiter pool, and legal review.",
    config: { horizon: MAINNET_CONFIG.horizon, sorobanRpc: MAINNET_CONFIG.sorobanRpc, usdc: MAINNET_CONFIG.usdc, passphrase: MAINNET_CONFIG.networkPassphrase },
    checks,
  };
}

// --- SSRF-safe webhook -------------------------------------------------
function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 169 && b === 254) || a >= 224;
  }
  const low = ip.toLowerCase();
  return low === "::1" || low.startsWith("fe80") || low.startsWith("fc") || low.startsWith("fd") || low.startsWith("::ffff:127.") || low.startsWith("::ffff:10.") || low.startsWith("::ffff:192.168.");
}
export async function validateWebhookUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { throw new Error("webhook url must be a valid https URL"); }
  if (url.protocol !== "https:") throw new Error("webhook url must be https");
  if (url.username || url.password) throw new Error("webhook url must not contain credentials");
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal"))
    throw new Error("webhook host must be a public host");
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error("webhook host must not be a private IP");
    return url;
  }
  const records = await dns.lookup(host, { all: true });
  if (!records.length || records.some((r) => isPrivateIp(r.address)))
    throw new Error("webhook host resolves to a private IP");
  return url;
}
export async function deliverWebhook(rawUrl, payload, fetchImpl = fetch) {
  const url = await validateWebhookUrl(rawUrl);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetchImpl(url, {
      method: "POST", redirect: "manual", signal: ctrl.signal,
      headers: { "content-type": "application/json", "user-agent": "VaultWork-webhook/7" },
      body: JSON.stringify({ source: "vaultwork", ...payload }),
    });
    return { delivered: res.status >= 200 && res.status < 300, status: res.status, host: url.hostname };
  } finally { clearTimeout(timer); }
}
