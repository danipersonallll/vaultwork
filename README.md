# VaultWork — verify the payment is locked before you start work

**Milestone escrow on Stellar: the client locks payment on-chain before work begins, the freelancer verifies it is real, and nobody can take it alone.**

**Live demo: https://vaultwork-delta.vercel.app** · **Demo video (97s): https://youtu.be/L1gp_shO1eY** · Stellar testnet, no real funds

[![CI](https://github.com/danipersonallll/vaultwork/actions/workflows/ci.yml/badge.svg)](https://github.com/danipersonallll/vaultwork/actions/workflows/ci.yml)

![VaultWork demo UI](docs/ui-desktop.png)

<img src="docs/ui-mobile.png" alt="VaultWork on mobile" width="260">

*Verify it yourself in one command: `npm run verify` — checks the live demo, both Soroban contracts, streaming vesting ticking, FX quote and agent run. Full lifecycle proof: `npm run smoke:v6` / `npm run smoke:v7`.*

## For judges — verify every claim in minutes

Requires Node 18+ (developed on Node 24). No other tooling for the judge path.

```bash
git clone https://github.com/danipersonallll/vaultwork.git && cd vaultwork
npm ci
npm run verify        # read-only check of the LIVE demo + both contracts
npm test              # 41 offline unit tests (no network, no secrets)
USDC_ISSUER=demo npm start   # full UI (EN/ID) + API at localhost:3000, zero accounts needed
```

| Claim | Where to confirm it |
|---|---|
| It runs | Live demo above; `GET /api/health` (version 7, testnet, 4 modes); `npm run verify` |
| Nobody can take the money alone | Solo release rejected `tx_bad_auth` and both dispute outcomes, full hashes in [DEMO.md](DEMO.md) (v2, v6, v7 sections); re-run `npm run smoke:v7` |
| Real Soroban contracts | Escrow `CDRMF2K2RLZ4C2OFXC55UPQHLSMVQY2SOC4ZAW43LETKIOL26NQPXBN7` and streaming `CDCSEL6NNADCEO4DU3LUC4NIGMEBK3EZK4E24SYRADNJEQFWN27Z4ZDW` on [stellar.expert testnet](https://stellar.expert/explorer/testnet/contract/CDRMF2K2RLZ4C2OFXC55UPQHLSMVQY2SOC4ZAW43LETKIOL26NQPXBN7); live state `GET /api/contract`, `GET /api/stream`; source + 8+8 tests in `contracts/` |
| Who it is for / why Stellar | "Why this, why Stellar" below — every figure sourced and dated |
| Code quality | 41 Node tests + 8+8 contract tests, [openapi.yaml](openapi.yaml), [AGENTS.md](AGENTS.md) |
| What is mocked / unfinished | "Honest limitations" below — demo-mode USDC is a labeled test asset, the agent delivery check is simulated, mainnet is **not** enabled |

Environment variables are only `PORT` (default 3000) and `USDC_ISSUER`
(default Circle testnet USDC; `demo` = runtime-issued test asset).
No secrets, database, or API keys. Full details: [AGENTS.md](AGENTS.md).

**The problem.** Freelancers and microtask workers — especially in
Indonesia and other emerging markets — routinely deliver work and then
get stiffed: the client ghosts, delays, or "forgets" to pay. Asking for
full payment up front loses the job; delivering first risks working for
free. Existing escrow services take a cut, need accounts on both sides,
and don't work for a $50 gig across borders.

**VaultWork** does one thing: it lets a freelancer **verify the
payment is locked on-chain before starting work**, so delivering first
and praying is over. No middleman holding funds, fees of a fraction of
a cent. Everything below — the modes, contracts, wallet flow, evidence
anchoring — exists to enforce that single promise:

1. The client **locks the payment on-chain up front**. The freelancer
   can verify the money is real before starting work.
2. Work gets approved → **release together**. Dispute → an arbiter
   settles it. Or, in time-lock mode, payment **unlocks automatically**
   at the milestone date.
3. **Nobody can take the money alone.** The ledger itself rejects it —
   proven on testnet, hashes in [DEMO.md](DEMO.md).

```mermaid
flowchart LR
    C[Client] -->|locks USDC/XLM| E[(Escrow on Stellar)]
    F[Freelancer] -->|delivers work| C
    C -->|approve: client + freelancer sign| R[Release / milestones]
    E --> R --> F
    A[Arbiter] -.->|dispute: arbiter + one side| E
    E -.->|ghosted: refund client + arbiter| C
```

## How the promise is enforced

| | Approval mode (2-of-3 multisig) | Time-lock mode (claimable balance) |
|---|---|---|
| Primitive | Escrow account, master weight 0, signers client/freelancer/arbiter, thresholds 2 | Claimable balance with time predicates |
| Release | **Early, on client approval** (client + freelancer) | Automatic at milestone date, freelancer claims in window |
| Milestones | Partial releases, each 2-of-3 approved | One balance per milestone |
| Dispute | Arbiter + either side settles | No arbiter; window expiry refunds client |
| Ghosting | Client + arbiter refund | Client reclaims after window |
| Best for | Most gigs, ongoing work | Fixed-date deliverables, agent-to-human tasks |

**Soroban contract mode** — a real Rust escrow contract
([contracts/escrow](contracts/escrow), 8 unit tests) deployed on testnet:
[`CDRMF2K2RLZ4C2OFXC55UPQHLSMVQY2SOC4ZAW43LETKIOL26NQPXBN7`](https://stellar.expert/explorer/testnet/contract/CDRMF2K2RLZ4C2OFXC55UPQHLSMVQY2SOC4ZAW43LETKIOL26NQPXBN7).
`initialize / fund / approve_release / refund / dispute_resolve` with
milestone state and events; funded with 30 XLM, milestone 1 released
on-chain, double-release rejected (`MilestoneAlreadySettled`). Live
state: `GET /api/contract` and the contract card in the demo UI. Full
proof: [contracts/escrow/DEPLOYMENT.md](contracts/escrow/DEPLOYMENT.md).

**Streaming milestone mode** — a second Soroban contract
([contracts/streaming](contracts/streaming), 8 unit tests) where funds
**vest linearly per second**: the freelancer withdraws the vested
amount at any moment, the client can cancel but only the *unvested*
remainder comes back. Proven on testnet three ways: a 60 XLM/120s
stream withdrawn mid-stream (36 XLM) and after (24 XLM), a cancelled
stream (54.2 XLM refunded, 5.8 XLM frozen-vested still withdrawn by
the freelancer), and a live 1,000 XLM/30-day stream powering the
ticking counter in the demo UI
([`CDCSEL6NNADCEO4DU3LUC4NIGMEBK3EZK4E24SYRADNJEQFWN27Z4ZDW`](https://stellar.expert/explorer/testnet/contract/CDCSEL6NNADCEO4DU3LUC4NIGMEBK3EZK4E24SYRADNJEQFWN27Z4ZDW),
live state `GET /api/stream`). Proof:
[contracts/streaming/DEPLOYMENT.md](contracts/streaming/DEPLOYMENT.md).

**Real wallet as client (v6)** — connect Freighter and *you* are the
client signer. One **atomic transaction** creates the escrow account,
locks it down (2-of-3, master weight 0) and funds it: the server
pre-signs with the fresh escrow master key (worthless after lockdown),
your wallet co-signs on-device, done. Release/refund co-sign the same
way (wallet + freelancer/arbiter); a wallet-only release attempt is
rejected by the ledger. Fresh wallet? One-click Friendbot funding and
USDC trustline onboarding are built in. Proven end-to-end on testnet
(XLM and USDC) in `scripts/smoke-v6.js`, hashes in [DEMO.md](DEMO.md).

**Delivery evidence anchoring (v6)** — the freelancer anchors a
SHA-256 fingerprint of the delivery (`escrowId|evidence`: file hash,
link, note) on-chain as a `manageData` entry. The evidence stays
off-chain; anyone can recompute the hash and match it against the
ledger timestamp, so "I delivered on Tuesday" is provable in a
dispute. `POST /api/evidence`, read back `GET /api/evidence/:account`.

**Live FX quote** — `GET /api/fx?amount=100` shows what the freelancer
actually receives: XLM→USDC via Horizon **mainnet** strict-send path
finding (read-only; testnet books quote fantasy prices, so we don't
use them) plus an IDR estimate from the ECB reference rate. No
mainnet transaction is ever sent. Example checked 2026-12-15 against the live demo:
100 XLM ≈ 11.88 USDC ≈ Rp218,821 (IDR is a labeled estimate;
the quote moves with the market — `GET /api/fx?amount=100` for now).

All modes support **XLM and USDC**. The USDC issuer is configurable
via `USDC_ISSUER` and **defaults to Circle's official testnet USDC**
(`GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`): the app
adds the trustline, you fund at the
[Circle faucet](https://faucet.circle.com) (web captcha, no API — that
step cannot be scripted, and we don't pretend otherwise).
`USDC_ISSUER=demo` switches to a runtime-issued test asset so
clone-and-run and the hosted demo need zero external accounts; the
escrow code is identical either way. A real trustline to Circle's
issuer is in the v3 proof run ([DEMO.md](DEMO.md)).

## Agent-friendly by design

Every action is one REST call with JSON in/out ([openapi.yaml](openapi.yaml)),
so agents that hire humans — or other agents — can lock, check, approve
and release escrows programmatically, with the same anti-stiffing
guarantee:

Or run the full autonomous loop — an agent hires a human, locks
escrow, verifies proof-of-funds, checks delivery, releases payment,
no human clicks:

```bash
VAULTWORK_API=https://vaultwork-delta.vercel.app node scripts/agent-hire.mjs
```

Last recorded run (2026-12-14, against the live demo): 100 test USDC
locked in escrow `GBUP7OLH3JASZKDCUBSX76O5I3VIM4V6FVNVQSRTK5QQS6ZS4C7KF7YL`,
setup tx `09eda40e…`, release tx `6343b27b…`, receipt digest
`d7c51499…` — full hashes in [DEMO.md](DEMO.md), live at
`GET /api/agent/last`. The delivery check in the demo script is a
simulated hash match; swap in real verification (tests, oracle,
reviewer signature).

```bash
# 1. Demo accounts (client, freelancer, arbiter)
curl -s -X POST localhost:3000/api/accounts
# 2. Lock a 250 USDC approval escrow
curl -s -X POST localhost:3000/api/escrows/multisig -H 'content-type: application/json' -d '{
  "clientSecret": "S...", "freelancer": "G...", "arbiter": "G...",
  "amount": "250", "asset": {"code": "USDC", "issuer": "G..."}}'
# 3. Approve + release a 50% milestone (client + freelancer sign)
curl -s -X POST localhost:3000/api/escrows/multisig/G.../release \
  -H 'content-type: application/json' -d '{
  "signerSecrets": ["S...client", "S...freelancer"],
  "destination": "G...freelancer", "amount": "125",
  "asset": {"code": "USDC", "issuer": "G..."}}'
```

## Why this, why Stellar (sourced numbers, accessed 2026-12-14/15)

| | Platform escrow today | VaultWork on Stellar |
|---|---|---|
| Freelancer fee | Fiverr: you earn 80% of the purchase amount — a flat 20% cut, incl. extras/tips ([Fiverr Help](https://help.fiverr.com/hc/en-us/articles/9234443621137-Your-earnings-page)). Upwork: variable freelancer service fee per contract (0–15% range reported since May 2025; Direct Contracts 5%, 0% with Freelancer Plus — [Upwork Support](https://support.upwork.com/hc/en-us/articles/360025040794-Direct-Contracts-bring-a-client-to-Upwork)) | No platform cut in the escrow itself; Stellar inclusion fee minimum is 100 stroops = 0.00001 XLM per operation ([Stellar docs](https://developers.stellar.org/docs/learn/fundamentals/fees-resource-limits-metering)) |
| Payout wait | Fiverr funds clear after a 14-day clearing period (7 for Pro/Top Rated/Seller Plus) ([Fiverr Help](https://help.fiverr.com/hc/en-us/articles/34069565843985-How-Fiverr-works-for-freelancers)) | Release settles when the ledger closes — ledgers close ~every 5 seconds ([Stellar docs](https://developers.stellar.org/docs/data/analytics/hubble/data-catalog/data-dictionary/bronze/history-ledgers)) |
| Who holds funds | The platform, under its terms | Nobody alone: 2-of-3 multisig / claim predicates / Soroban contract, enforced by the ledger |
| Proof before work | Screenshot / platform UI | Shareable proof-of-funds link read live from Horizon |
| Dispute evidence | Platform chat logs | SHA-256 delivery fingerprint anchored on-chain, recomputable by anyone |

Market: Grand View Research values the global freelance platforms
market at USD 6.4 billion in 2025, projected USD 24.2 billion by 2033
(18.6% CAGR 2026–2033) —
[Grand View Research](https://www.grandviewresearch.com/industry-analysis/freelance-platforms-market-report).
Estimates vary by methodology; we cite one source rather than cherry-pick.
VaultWork does not need to beat the marketplaces at matching — it is the
trust layer for gigs that already happen off-platform (DMs, referrals,
agents hiring humans), where today there is no escrow at all.

**v7 additions:** full dispute flow in UI + API (arbiter co-signs with
the winner, destination forced to the winner, proven both outcomes on
testnet — `npm run smoke:v7`), milestone templates (50/30/20, 30/70,
thirds, quarters; stroop-exact splits), escrow dashboard (local list +
proof links), SSRF-safe webhook test delivery (https public hosts only),
and a mainnet-readiness dry-run (`GET /api/mainnet/readiness` — config
validated, **not enabled**, no mainnet transaction sent).

## What's new vs naive escrow

Escrow itself is not new. What is new here is making **proof-before-work**
the product: a shareable live proof link, a wallet-as-client atomic lock,
delivery-evidence anchoring, and a portable reputation receipt, all
around one promise. The four modes are four enforcement options for that
same promise, not four products — the judge path is approval mode.
Naive escrow demos lock funds and show a balance; VaultWork closes the
whole trust loop a freelancer actually lives:

| Trust problem | Naive escrow | VaultWork |
|---|---|---|
| "Is the money real before I start?" | Screenshot / trust me | **Shareable proof link** `/?escrow=<id>` — live locked amount, parties and rule, read straight from Horizon |
| "Client approved, pay me now" | Wait for a timer | **2-of-3 approval release**, milestones, arbiter dispute path |
| "Don't make me hand over my secret key" | Paste secret into a form | **Your Freighter wallet IS the client**: one atomic create+lock+fund tx signed on-device; secrets never leave the wallet |
| "I delivered, client says I didn't" | Chat screenshots | **Evidence fingerprint anchored on-chain**: SHA-256 of the delivery bound to the escrow, ledger-timestamped, recomputable by anyone |
| "Prove to the next client you delivered" | Nothing portable | **Reputation receipt**: settlement tx + SHA-256 digest anyone can re-derive from Horizon, downloadable JSON |
| "I want dollars" | Volatile token only | **USDC** (Circle testnet issuer by default) + XLM |
| "My agent hires humans" | Human-only UI | **REST API + OpenAPI** for every action, same guarantees |
| "Can I even try it?" | Clone, configure, pray | **One-click deploy** (Render blueprint / Docker) + clone-and-run demo mode |

## Live demo

**Try it now: https://vaultwork-delta.vercel.app — demo video: https://youtu.be/L1gp_shO1eY** (Stellar testnet, no real funds).

Or deploy your own in one click: Render → New → Blueprint → this repo
(`render.yaml` included, free tier, health check on `/api/health`), or
`docker build -t vaultwork . && docker run -p 3000:3000 vaultwork`.
The hosted demo sets `USDC_ISSUER=demo` so judges need no faucet
captcha; remove that env var for Circle testnet USDC. The app is
stateless (all state is on-ledger), binds `0.0.0.0:$PORT`, and needs
no secrets or database.

## Run it (Stellar testnet, no real funds)

```bash
npm ci
npm start            # demo UI (EN/ID) + API on http://localhost:3000
npm test             # 41 offline unit tests (+ 8+8 Soroban contract tests: cd contracts/escrow && cargo test; cd ../streaming && cargo test)
npm run smoke        # v1 live proof: time-lock create/claim + reclaim
npm run smoke:v2     # v2 live proof: multisig + USDC + milestones
npm run smoke:v3     # v3 live proof: wallet-sign XDR flow, proof links,
                     # receipts, Circle USDC trustline (boots the server)
npm run smoke:v6     # v6 live proof: wallet-as-client atomic escrow (XLM+USDC),
                     # evidence anchoring, solo-release rejection
npm run smoke:v7     # v7 live proof: arbiter dispute both outcomes, templates,
                     # webhook SSRF guard, mainnet-readiness dry-run
npm run verify       # one-command judge check of the LIVE demo (read-only)
USDC_ISSUER=demo npm start   # zero-account demo dollars
```

The demo UI walks the full flow — connect Freighter or create demo
accounts, lock, approve/release milestones, refund, even "try stealing
it alone" (Stellar rejects it) — linking every step to its real
testnet transaction, with a copyable proof link and a downloadable
reputation receipt after settlement.

## Architecture

- `src/escrow.js` — time-lock mode: claim predicates, create/claim/
  reclaim, trustlines, demo USD issuance, Horizon I/O.
- `src/multisig.js` — approval mode: 2-of-3 escrow account lifecycle,
  milestone releases, dispute/refund paths, live status.
- `src/assets.js` — asset resolution, USDC issuer config, milestone splitting.
- `src/proof.js` — shareable proof-of-funds + reputation receipts.
- `src/wallet.js` — wallet-as-client atomic escrow build, Friendbot
  wallet funding, trustline XDR, evidence anchoring (manageData hash).
- `src/v7.js` — dispute winner guard, milestone templates, SSRF-safe
  webhook delivery, mainnet-readiness dry-run (not enabled).
- `scripts/verify.mjs` — one-command live verification for judges.
- `AGENTS.md` — judge/agent quickstart, env vars, proof map, honesty rules.
- `src/soroban.js` — live state of the deployed Soroban escrow contract
  via RPC simulation (`GET /api/contract`).
- `contracts/escrow/` — Soroban escrow contract (Rust + soroban-sdk),
  unit tests, deployment proof.
- `contracts/streaming/` — Soroban streaming/vesting escrow contract,
  unit tests, deployment proof (3 instances).
- `src/streaming.js` — live vesting state via RPC (`GET /api/stream`).
- `src/fx.js` — live XLM→USDC path quote + IDR estimate (`GET /api/fx`).
- `scripts/agent-hire.mjs` — autonomous agent-to-human hiring demo;
  `src/agentRun.js` — its recorded run served at `GET /api/agent/last`.
- `api/index.js` + `vercel.json` — Vercel serverless entry (live demo).
- `src/server.js` — Express REST API + static demo UI (`public/`);
  exports the app, listens on `0.0.0.0:$PORT` when run directly.
- `render.yaml` / `Dockerfile` — one-click deploy.
- `openapi.yaml` — full API specification.
- `scripts/smoke*.js` — live testnet proof runs; `test/` — unit tests.

## Live proof (testnet)

Executed on Stellar testnet, 2026-12-13 — approval escrow with
single-signer theft rejected (`tx_bad_auth`), 50/30 XLM milestones
early-released, 20 XLM arbiter refund; 250 USDC dispute release;
75 USDC time-lock claim; v3 wallet-co-signed 60 USDC milestone release
with proof link + reputation receipt, wallet-signed claim, and a real
trustline to Circle's testnet USDC issuer. Re-run 2026-12-15:
arbiter dispute resolved both ways on testnet — freelancer-wins
release [`2f5a5e77…`](https://stellar.expert/explorer/testnet/tx/2f5a5e77c2887f239181d2061f3bc760c87b68ba232979c2ab1bfb91e42fa411),
client-wins refund [`2515be02…`](https://stellar.expert/explorer/testnet/tx/2515be02b808c465736f4bd6818c647c0b3fc972818635ada59fa06bcf6c78ea),
dispute without the arbiter rejected before submission. All hashes
and accounts: [DEMO.md](DEMO.md).

## Honest limitations

- **Testnet only.** No mainnet code path is enabled; Friendbot funds the
  demo. The primitives are identical on mainnet.
- **Demo-mode USDC is a test asset** (`USDC_ISSUER=demo`, used by the
  hosted demo so judges skip the faucet captcha). Default mode is
  Circle's real testnet USDC; funding it needs the Circle faucet's web
  captcha, which cannot be automated — documented, not hidden.
- **The arbiter is a trusted party** in approval and contract modes —
  that's the point of dispute resolution, but choose one both sides
  accept. The Soroban contract enforces milestone accounting on-chain;
  automating dispute *evidence* rules is roadmap.
- **~3 XLM reserve** stays in each multisig escrow account (Stellar
  minimum balance for account + signers). Time-lock mode has no reserve.
- **FX quote is a mainnet price read**, clearly labeled — the demo
  escrow runs on testnet and no mainnet transaction is sent. Testnet
  path quotes are meaningless (thin books), so we don't show them.
- **The agent demo's delivery check is simulated** (hash match in
  `scripts/agent-hire.mjs`); the escrow lock/verify/release loop and
  all tx hashes are real testnet transactions.
- **Wallet signing is the production path** (Freighter is the client
  signer; secrets stay on device). The per-request-secret endpoints
  remain for agents/scripts on testnet and are never stored or logged;
  in the demo UI the freelancer/arbiter are demo accounts whose secret
  co-signs server-side — in production each party signs in their own
  wallet through the same XDR flow. Never send mainnet secrets to any API.

## Roadmap

1. IDR on/off-ramp guidance for Indonesian freelancers cashing out USDC.
2. Soroban-automated dispute rules on top of the deployed contracts
   (streaming shipped in v5; evidence anchoring shipped in v6).
3. Agent SDK wrapper around the REST API.
4. Mainnet launch with Circle USDC and a vetted arbiter pool.

## Disclosure

Built during the Stellar Hacks: Full Orbit hackathon window with
AI assistance; design, code, and testnet runs were produced in that
window and are documented in `DEMO.md`. Testnet only — no real funds.

MIT license.
