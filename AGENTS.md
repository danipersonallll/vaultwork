# AGENTS.md — VaultWork (for judges, agents, and contributors)

VaultWork is milestone escrow for freelancers on **Stellar testnet**:
the client locks XLM/USDC before work starts, the freelancer verifies
the locked payment through a shareable proof link, and nobody can take
the money alone (2-of-3 multisig, claimable-balance time-lock, and two
Soroban contracts). No real funds anywhere in this repo or demo.

## Verify it in under a minute (read-only)

```bash
git clone https://github.com/danipersonallll/vaultwork.git
cd vaultwork
npm ci
npm run verify   # checks the LIVE demo + both Soroban contracts, read-only
npm test         # 41 offline unit tests, no network, no secrets
```

Live demo: https://vaultwork-delta.vercel.app ·
Video (97s): https://youtu.be/L1gp_shO1eY ·
Health: https://vaultwork-delta.vercel.app/api/health

## Run it yourself (one command after install)

```bash
USDC_ISSUER=demo npm start   # UI (EN/ID) + API on http://localhost:3000
```

That is the zero-account mode: a runtime-issued **test** USDC asset, so
no faucet, wallet, or secret is needed to try the full flow. Plain
`npm start` defaults to Circle's official testnet USDC issuer instead
(funding it needs the Circle faucet's web captcha — see README).

## Environment variables (complete list)

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | HTTP port; server binds `0.0.0.0:$PORT` |
| `USDC_ISSUER` | Circle testnet issuer | `demo` = runtime-issued test asset; unset/`circle` = Circle testnet USDC; or a `G...` issuer you control |

No other configuration, secrets, database, or API keys are required.
State lives on-ledger (Horizon/Soroban RPC reads), not in the server.

## On-chain proof (Stellar testnet)

- Soroban escrow contract:
  `CDRMF2K2RLZ4C2OFXC55UPQHLSMVQY2SOC4ZAW43LETKIOL26NQPXBN7`
  (live state: `GET /api/contract`)
- Soroban streaming contract:
  `CDCSEL6NNADCEO4DU3LUC4NIGMEBK3EZK4E24SYRADNJEQFWN27Z4ZDW`
  (live vesting: `GET /api/stream`)
- Full transaction log with hashes: [DEMO.md](DEMO.md)
- Contract deployment proof: `contracts/escrow/DEPLOYMENT.md`,
  `contracts/streaming/DEPLOYMENT.md` (current instances are flagged
  at the top of each file; older instances are historical proof)
- Re-run the lifecycles yourself: `npm run smoke:v2`, `smoke:v3`,
  `smoke:v6`, `smoke:v7` (testnet, Friendbot-funded throwaway accounts)

## Map of the code

- `src/server.js` — Express REST API + static UI; spec in `openapi.yaml`
- `src/escrow.js` — time-lock mode (claimable balances)
- `src/multisig.js` — approval mode (2-of-3 multisig, milestones)
- `src/wallet.js` — Freighter wallet-as-client atomic escrow, evidence anchoring
- `src/proof.js` — proof-of-funds links + reputation receipts
- `src/soroban.js` / `src/streaming.js` — live contract state via RPC
- `src/fx.js` — XLM→USDC mainnet path quote (read-only, labeled) + IDR estimate
- `src/v7.js` — dispute guard, milestone templates, webhook SSRF guard,
  mainnet-readiness dry-run (not enabled)
- `contracts/escrow/`, `contracts/streaming/` — Rust Soroban contracts,
  8 + 8 unit tests (`cargo test` in each)
- `public/index.html` — bilingual (EN/ID) demo UI, no build step
- `scripts/verify.mjs` — one-command live verification for judges
- `scripts/agent-hire.mjs` — autonomous agent-to-human hiring demo

## Honesty rules for anyone editing this repo

- Testnet only. Never claim mainnet is enabled; the mainnet-readiness
  endpoint is a dry-run and says so.
- Demo-mode USDC is a worthless test asset and must stay labeled as such.
- The FX quote is a mainnet **price read**; no mainnet transaction is sent.
- The agent demo's delivery check is simulated (hash match); its escrow
  transactions are real testnet transactions. Keep that disclosure.
- Never commit secrets (`.env`, `*.pem`, `*.key` are gitignored).
  Per-request secret endpoints exist for testnet agents/scripts only;
  wallet signing (Freighter, on-device) is the production path.
- Every number in the docs needs a source and a date, or it comes out.
  Test counts must match reality: 41 Node tests + 8 + 8 contract tests
  at time of writing (2026-12-15).
