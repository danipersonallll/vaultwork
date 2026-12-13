// Live FX / path-payment quote: what the freelancer actually receives.
//
// The XLM -> USDC rate comes from Horizon strict-send path finding on
// Stellar MAINNET, read-only: testnet order books are thin and quote
// fantasy prices (100 testnet XLM "worth" 237 test USDC when checked
// 2026-12-14), so a testnet quote would be a lie. No mainnet
// transaction is ever built or sent — this is a price read, clearly
// labeled, so a freelancer can see "100 XLM ≈ 12.39 USDC ≈ Rp227.800"
// before accepting a gig. The USD -> IDR rate is the ECB reference
// rate via frankfurter.dev (daily, dated in the response).

import { fetchRetry } from "./escrow.js";

export const MAINNET_HORIZON = "https://horizon.stellar.org";
// Circle's official USDC issuer on Stellar mainnet.
export const CIRCLE_MAINNET_USDC_ISSUER =
  "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

let cache = { at: 0, value: null };
const CACHE_MS = 60_000;

export function validateQuoteAmount(amount) {
  const s = String(amount ?? "100").trim();
  if (!/^\d+(\.\d{1,7})?$/.test(s) || !(Number(s) > 0) || Number(s) > 1_000_000) {
    throw new Error("amount must be a positive XLM number up to 1,000,000");
  }
  return s;
}

/** Pure math: given path quote + IDR rate, build the response numbers. */
export function buildQuote({ amountXlm, destinationUsdc, usdIdr, idrDate }) {
  const xlm = Number(amountXlm);
  const usdc = Number(destinationUsdc);
  const perXlm = usdc / xlm;
  return {
    amountXlm: xlm,
    usdc: Number(usdc.toFixed(7)),
    usdcPerXlm: Number(perXlm.toFixed(7)),
    usdIdr: usdIdr ?? null,
    idrDate: idrDate ?? null,
    idrEstimate: usdIdr ? Math.round(usdc * usdIdr) : null,
    idrPerXlm: usdIdr ? Math.round(perXlm * usdIdr) : null,
  };
}

export async function getFxQuote(amountXlm = "100") {
  const amount = validateQuoteAmount(amountXlm);
  const now = Date.now();
  if (cache.value && cache.amount === amount && now - cache.at < CACHE_MS) {
    return cache.value;
  }
  const dest = encodeURIComponent(`USDC:${CIRCLE_MAINNET_USDC_ISSUER}`);
  const pathUrl =
    `${MAINNET_HORIZON}/paths/strict-send?source_asset_type=native` +
    `&source_amount=${amount}&destination_assets=${dest}`;
  const [pathRes, idrRes] = await Promise.all([
    fetchRetry(pathUrl),
    fetchRetry("https://api.frankfurter.dev/v1/latest?base=USD&symbols=IDR").catch(() => null),
  ]);
  if (!pathRes.ok) throw new Error(`Horizon path quote HTTP ${pathRes.status}`);
  const paths = await pathRes.json();
  const record = paths?._embedded?.records?.[0];
  if (!record) throw new Error("No XLM->USDC path found on mainnet Horizon");

  let usdIdr = null;
  let idrDate = null;
  if (idrRes?.ok) {
    const idr = await idrRes.json().catch(() => null);
    if (idr?.rates?.IDR) {
      usdIdr = idr.rates.IDR;
      idrDate = idr.date ?? null;
    }
  }

  const value = {
    ...buildQuote({
      amountXlm: amount,
      destinationUsdc: record.destination_amount,
      usdIdr,
      idrDate,
    }),
    source: "Horizon mainnet strict-send path finding (read-only quote, no mainnet transaction)",
    idrSource: usdIdr ? "ECB reference rate via frankfurter.dev" : null,
    note: "Escrow itself runs on testnet in this demo; the quote shows the real mainnet rate a freelancer would receive via path payment.",
    quotedAt: new Date().toISOString(),
  };
  cache = { at: now, amount, value };
  return value;
}
