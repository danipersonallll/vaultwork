# VaultWork — escrow that protects freelancers, on Stellar

**The problem.** Freelancers and microtask workers — especially in
Indonesia and other emerging markets — routinely deliver work and then
get stiffed: the client ghosts, delays, or "forgets" to pay. Asking for
full payment up front loses the job; delivering first risks working for
free. Existing escrow services take a cut, need accounts on both sides,
and don't work for a $50 gig across borders.

**VaultWork** ("hold it for now") is milestone escrow built purely from
Stellar ledger primitives — no middleman holding funds, no smart
contract deployment risk, fees of a fraction of a cent:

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

## Two modes, pick per gig

| | Approval mode (2-of-3 multisig) | Time-lock mode (claimable balance) |
|---|---|---|
| Primitive | Escrow account, master weight 0, signers client/freelancer/arbiter, thresholds 2 | Claimable balance with time predicates |
| Release | **Early, on client approval** (client + freelancer) | Automatic at milestone date, freelancer claims in window |
| Milestones | Partial releases, each 2-of-3 approved | One balance per milestone |
| Dispute | Arbiter + either side settles | No arbiter; window expiry refunds client |
| Ghosting | Client + arbiter refund | Client reclaims after window |
| Best for | Most gigs, ongoing work | Fixed-date deliverables, agent-to-human tasks |

Both modes support **XLM and USDC-style assets**. Freelancers want
dollars: the demo issues a test asset with code `USDC` from a runtime
issuer account (Circle's testnet USDC faucet needs a developer account,
which would break clone-and-run; the escrow code is asset-agnostic, so
production swaps in Circle's real USDC issuer with one config change).

## Agent-friendly by design

Every action is one REST call with JSON in/out ([openapi.yaml](openapi.yaml)),
so agents that hire humans — or other agents — can lock, check, approve
and release escrows programmatically, with the same anti-stiffing
guarantee:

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

## Run it (Stellar testnet, no real funds)

```bash
npm install
npm start            # demo UI (EN/ID) + API on http://localhost:3000
npm test             # 13 offline unit tests
npm run smoke        # v1 live proof: time-lock create/claim + reclaim
npm run smoke:v2     # v2 live proof: multisig + USDC + milestones
```

The demo UI walks the full flow — create accounts, lock, approve/release
milestones, refund, even "try stealing it alone" (Stellar rejects it) —
linking every step to its real testnet transaction.

## Architecture

- `src/escrow.js` — time-lock mode: claim predicates, create/claim/
  reclaim, trustlines, demo USD issuance, Horizon I/O.
- `src/multisig.js` — approval mode: 2-of-3 escrow account lifecycle,
  milestone releases, dispute/refund paths, live status.
- `src/assets.js` — asset resolution (XLM / USD), milestone splitting.
- `src/server.js` — Express REST API + static demo UI (`public/`).
- `openapi.yaml` — full API specification.
- `scripts/smoke*.js` — live testnet proof runs; `test/` — unit tests.

## Live proof (testnet)

Executed on Stellar testnet, 2026-12-13 — approval escrow with
single-signer theft rejected (`tx_bad_auth`), 50/30 XLM milestones
early-released, 20 XLM arbiter refund; 250 USDC dispute release;
75 USDC time-lock claim. All hashes and accounts: [DEMO.md](DEMO.md).

## Honest limitations

- **Testnet only.** No mainnet code path is enabled; Friendbot funds the
  demo. The primitives are identical on mainnet.
- **Demo USDC is a test asset**, not Circle USDC (see above). Worthless
  by design; production uses the real issuer.
- **The arbiter is a trusted party** in approval mode — that's the
  point of dispute resolution, but choose one both sides accept. A
  Soroban contract could automate evidence rules later; multisig runs
  today with zero deployment risk, which is why v2 chose it.
- **~3 XLM reserve** stays in each multisig escrow account (Stellar
  minimum balance for account + signers). Time-lock mode has no reserve.
- **Secrets travel per-request** in the demo API and are never stored.
  Production needs wallet signing (e.g. Freighter) so secrets never
  leave the user's device. Never send mainnet secrets to any API.

## Roadmap

1. Wallet signing (Freighter) + shareable "proof of funds" escrow links
   a freelancer can send a client before starting work.
2. Real Circle USDC + IDR on/off-ramp guidance for Indonesian
   freelancers.
3. Soroban contract for automated dispute evidence and streaming
   milestone releases.
4. Agent SDK wrapper around the REST API.

## Disclosure

Built during the Stellar Hacks: Full Orbit hackathon window with
AI assistance; design, code, and testnet runs were produced in that
window and are documented in `DEMO.md`. Testnet only — no real funds.

MIT license.
