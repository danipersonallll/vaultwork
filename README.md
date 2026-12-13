# TahanDulu — milestone escrow for freelancers on Stellar

**The problem.** Freelancers and microtask workers — especially in Indonesia
and other emerging markets — routinely deliver work and then get stiffed:
the client ghosts, delays, or "forgets" to pay. Asking for full payment up
front loses the job; delivering first risks working for free.

**TahanDulu** ("hold it for now") splits the difference with a Stellar
**claimable balance** as escrow:

1. The client locks the milestone payment on-chain up front. The freelancer
   can see the money is real before starting.
2. The payment **unlocks automatically at the milestone date**. The
   freelancer claims it inside a claim window — the client cannot block,
   delay, or stiff them after that point.
3. If the freelancer ghosts and never claims inside the window, the client
   **reclaims** the money after the window closes.

The rules are enforced by the Stellar ledger's claim predicates, not by a
middleman holding funds:

| Claimant   | Predicate                                   | Meaning |
|------------|---------------------------------------------|---------|
| Freelancer | `AND(NOT before releaseAt, before reclaimAt)` | claim only inside `[releaseAt, reclaimAt)` |
| Client     | `NOT before reclaimAt`                      | reclaim only after the window closes |

No race condition: after `reclaimAt` the freelancer predicate is false
forever, so exactly one side can ever take the money.

## Agent-friendly by design

Every action is one REST call with JSON in/out, so AI agents that hire
humans (or other agents) for tasks can lock, check, claim, and reclaim
escrows programmatically — agent-to-human payments with the same
anti-stiffing guarantee.

## Run it (Stellar testnet, no real funds)

```bash
npm install
npm start          # demo UI + API on http://localhost:3000
npm test           # offline unit tests (predicate building, validation)
npm run smoke      # live testnet lifecycle: create/claim + create/reclaim
```

The demo UI creates Friendbot-funded testnet accounts and walks through
lock → claim / reclaim, linking every step to its real transaction.

## API

| Endpoint | Body | Returns |
|----------|------|---------|
| `POST /api/accounts` | `{}` | Friendbot-funded testnet `{publicKey, secret}` |
| `GET /api/accounts/:publicKey` | — | `{balanceXLM}` |
| `POST /api/escrows` | `{clientSecret, freelancer, amount, releaseInSeconds, graceSeconds}` | `{balanceId, txHash, releaseAt, reclaimAt, phase}` |
| `GET /api/escrows?account=G...` | — | open escrows where account is a claimant |
| `GET /api/escrows/:balanceId` | — | live status from Horizon (`settled` once claimed) |
| `POST /api/escrows/:balanceId/claim` | `{secret}` | freelancer claim tx |
| `POST /api/escrows/:balanceId/reclaim` | `{secret}` | client reclaim tx |

Secrets are accepted per-request for the testnet demo and never stored or
logged. **Never send mainnet secrets to any API, including this one.**

## Architecture

- `src/escrow.js` — core library: predicate construction, amount/timing
  validation, create/claim/reclaim/list/status against Horizon testnet.
- `src/server.js` — Express REST API + static demo UI (`public/index.html`).
- `scripts/smoke.js` — live testnet proof run (see `DEMO.md` for hashes).
- `test/escrow.test.js` — offline unit tests.

## Live proof (testnet)

Full lifecycle executed on Stellar testnet on 2026-12-13 — create, early
claim rejected by predicates, claim; create, early reclaim rejected,
reclaim. Transaction hashes and account IDs: see [DEMO.md](DEMO.md).

## Honest limitations

- **Time-based release only (v1).** Claimable-balance predicates are time
  conditions; there is no "client approves delivery → release early"
  condition. If work finishes early, payment still unlocks at the agreed
  milestone date. Early-release approval and dispute resolution need a
  Soroban contract — that's the roadmap, and the predicate window design
  carries over.
- **Native XLM only** in the demo (claimable balances support any Stellar
  asset, e.g. USDC, with a one-line change).
- **Testnet only.** No mainnet code path is enabled; Friendbot funds the
  demo accounts.
- Amounts are capped at 1,000,000 XLM in validation as a demo guardrail.

## Roadmap

1. Soroban escrow contract: delivery-approval early release, partial
   milestone splits, dispute arbiter.
2. USDC support + IDR on/off-ramp guidance for Indonesian freelancers.
3. Shareable escrow links ("proof of funds" page a freelancer can send a
   client before starting work).
4. Agent SDK wrapper around the REST API.

## Disclosure

Built during the Stellar Hacks: Full Orbit hackathon window with
AI assistance; design, code, and testnet runs were produced in that window
and are documented in `DEMO.md`. Testnet only — no real funds moved.

MIT license.
