# VaultWork — escrow that protects freelancers, on Stellar

**The problem.** Freelancers and microtask workers — especially in
Indonesia and other emerging markets — routinely deliver work and then
get stiffed: the client ghosts, delays, or "forgets" to pay. Asking for
full payment up front loses the job; delivering first risks working for
free. Existing escrow services take a cut, need accounts on both sides,
and don't work for a $50 gig across borders.

**VaultWork** is milestone escrow on Stellar — no middleman holding
funds, fees of a fraction of a cent, four modes from ledger primitives
to deployed Soroban contracts:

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

## Four modes, pick per gig

| | Approval mode (2-of-3 multisig) | Time-lock mode (claimable balance) |
|---|---|---|
| Primitive | Escrow account, master weight 0, signers client/freelancer/arbiter, thresholds 2 | Claimable balance with time predicates |
| Release | **Early, on client approval** (client + freelancer) | Automatic at milestone date, freelancer claims in window |
| Milestones | Partial releases, each 2-of-3 approved | One balance per milestone |
| Dispute | Arbiter + either side settles | No arbiter; window expiry refunds client |
| Ghosting | Client + arbiter refund | Client reclaims after window |
| Best for | Most gigs, ongoing work | Fixed-date deliverables, agent-to-human tasks |

**Soroban contract mode** — a real Rust escrow contract
([contracts/escrow](contracts/escrow), 7 unit tests) deployed on testnet:
[`CDRMF2K2RLZ4C2OFXC55UPQHLSMVQY2SOC4ZAW43LETKIOL26NQPXBN7`](https://stellar.expert/explorer/testnet/contract/CDRMF2K2RLZ4C2OFXC55UPQHLSMVQY2SOC4ZAW43LETKIOL26NQPXBN7).
`initialize / fund / approve_release / refund / dispute_resolve` with
milestone state and events; funded with 30 XLM, milestone 1 released
on-chain, double-release rejected (`MilestoneAlreadySettled`). Live
state: `GET /api/contract` and the contract card in the demo UI. Full
proof: [contracts/escrow/DEPLOYMENT.md](contracts/escrow/DEPLOYMENT.md).

**Streaming milestone mode** — a second Soroban contract
([contracts/streaming](contracts/streaming), 7 unit tests) where funds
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

**Live FX quote** — `GET /api/fx?amount=100` shows what the freelancer
actually receives: XLM→USDC via Horizon **mainnet** strict-send path
finding (read-only; testnet books quote fantasy prices, so we don't
use them) plus an IDR estimate from the ECB reference rate. No
mainnet transaction is ever sent. Example at time of writing:
100 XLM ≈ 12.39 USDC ≈ Rp227,800.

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

## Why VaultWork wins

Naive escrow demos lock funds and show a balance. VaultWork closes the
whole trust loop a freelancer actually lives:

| Trust problem | Naive escrow | VaultWork |
|---|---|---|
| "Is the money real before I start?" | Screenshot / trust me | **Shareable proof link** `/?escrow=<id>` — live locked amount, parties and rule, read straight from Horizon |
| "Client approved, pay me now" | Wait for a timer | **2-of-3 approval release**, milestones, arbiter dispute path |
| "Don't make me hand over my secret key" | Paste secret into a form | **Freighter wallet signing**: server builds XDR, wallet signs, secrets never leave the device |
| "Prove to the next client you delivered" | Nothing portable | **Reputation receipt**: settlement tx + SHA-256 digest anyone can re-derive from Horizon, downloadable JSON |
| "I want dollars" | Volatile token only | **USDC** (Circle testnet issuer by default) + XLM |
| "My agent hires humans" | Human-only UI | **REST API + OpenAPI** for every action, same guarantees |
| "Can I even try it?" | Clone, configure, pray | **One-click deploy** (Render blueprint / Docker) + clone-and-run demo mode |

## Live demo

**Try it now: https://vaultwork-delta.vercel.app — demo video: https://youtu.be/I31dGtpfXxg** (Stellar testnet, no real funds).

Or deploy your own in one click: Render → New → Blueprint → this repo
(`render.yaml` included, free tier, health check on `/api/health`), or
`docker build -t vaultwork . && docker run -p 3000:3000 vaultwork`.
The hosted demo sets `USDC_ISSUER=demo` so judges need no faucet
captcha; remove that env var for Circle testnet USDC. The app is
stateless (all state is on-ledger), binds `0.0.0.0:$PORT`, and needs
no secrets or database.

## Run it (Stellar testnet, no real funds)

```bash
npm install
npm start            # demo UI (EN/ID) + API on http://localhost:3000
npm test             # 32 offline unit tests (+ 8+8 Soroban contract tests: cd contracts/escrow && cargo test; cd ../streaming && cargo test)
npm run smoke        # v1 live proof: time-lock create/claim + reclaim
npm run smoke:v2     # v2 live proof: multisig + USDC + milestones
npm run smoke:v3     # v3 live proof: wallet-sign XDR flow, proof links,
                     # receipts, Circle USDC trustline (boots the server)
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
trustline to Circle's testnet USDC issuer. All hashes and accounts:
[DEMO.md](DEMO.md).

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
- **Wallet signing is the production path** (Freighter co-sign/claim,
  secrets stay on device). The per-request-secret endpoints remain for
  agents/scripts on testnet and are never stored or logged; the
  demo co-signer secret in the UI flow stands in for the second party's
  own wallet. Never send mainnet secrets to any API.

## Roadmap

1. IDR on/off-ramp guidance for Indonesian freelancers cashing out USDC.
2. Soroban-automated dispute evidence on top of the deployed contracts
   (streaming milestones shipped in v5).
3. Agent SDK wrapper around the REST API.
4. Mainnet launch with Circle USDC and a vetted arbiter pool.

## Disclosure

Built during the Stellar Hacks: Full Orbit hackathon window with
AI assistance; design, code, and testnet runs were produced in that
window and are documented in `DEMO.md`. Testnet only — no real funds.

MIT license.
