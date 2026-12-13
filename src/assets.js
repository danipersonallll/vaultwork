// Asset handling: native XLM plus a USD stablecoin-style asset.
//
// Freelancers want dollars, not volatile tokens. On Stellar mainnet the
// production choice is Circle's USDC (issuer
// GA5ZSEJYB37JRC5AVCIA5MOP4THTM335X2K3THI6B2BBG3Q6P... see Circle docs).
// Circle also runs a testnet USDC issuer
// (GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5), but its
// faucet requires a Circle developer account, which would break the
// clone-and-run demo. So the demo issues its own test asset with code
// "USDC" from a throwaway Friendbot-funded issuer account, created at
// runtime. It behaves exactly like real USDC on-ledger (trustline +
// issuer), it just has no monetary value. The escrow code itself is
// asset-agnostic: pass { code, issuer } and it works with the real thing.

import { Asset, Keypair } from "@stellar/stellar-sdk";

export const XLM = "XLM";

/**
 * Resolve an asset spec to a Stellar Asset.
 * Accepts: undefined/"XLM" (native), { code, issuer }, or "CODE:ISSUER".
 * Pure function, unit-tested.
 */
export function resolveAsset(spec) {
  if (spec === undefined || spec === null || spec === "" || spec === XLM) {
    return Asset.native();
  }
  let code, issuer;
  if (typeof spec === "string") {
    const parts = spec.split(":");
    if (parts.length !== 2) {
      throw new Error(`Invalid asset "${spec}": use "XLM" or "CODE:ISSUER"`);
    }
    [code, issuer] = parts;
  } else if (typeof spec === "object") {
    ({ code, issuer } = spec);
  }
  if (!code || !/^[A-Za-z0-9]{1,12}$/.test(code)) {
    throw new Error(`Invalid asset code "${code}"`);
  }
  if (code === XLM) return Asset.native();
  Keypair.fromPublicKey(issuer); // throws on malformed issuer
  return new Asset(code, issuer);
}

/** Human/JSON description of an asset. Pure. */
export function describeAsset(asset) {
  return asset.isNative()
    ? { code: XLM, issuer: null }
    : { code: asset.getCode(), issuer: asset.getIssuer() };
}

/**
 * Split a total into milestone amounts by percentage.
 * Percentages must be positive and sum to 100. Returns decimal strings
 * with 7 places max, last milestone absorbs rounding dust so the parts
 * always sum exactly to the total. Pure, unit-tested.
 */
export function splitMilestones(total, percents) {
  const totalNum = Number(total);
  if (!(totalNum > 0)) throw new Error("Milestone total must be > 0");
  if (!Array.isArray(percents) || percents.length === 0) {
    throw new Error("percents must be a non-empty array");
  }
  if (percents.some((p) => !(Number(p) > 0))) {
    throw new Error("Every milestone percent must be > 0");
  }
  const sum = percents.reduce((a, p) => a + Number(p), 0);
  if (Math.abs(sum - 100) > 1e-9) {
    throw new Error(`Milestone percents must sum to 100 (got ${sum})`);
  }
  const stroops = Math.round(totalNum * 1e7);
  let allocated = 0;
  return percents.map((p, i) => {
    const part =
      i === percents.length - 1
        ? stroops - allocated
        : Math.round((stroops * Number(p)) / 100);
    allocated += part;
    return (part / 1e7).toFixed(7).replace(/\.?0+$/, "");
  });
}
