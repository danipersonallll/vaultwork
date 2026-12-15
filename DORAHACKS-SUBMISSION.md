# VaultWork — DoraHacks submission package (ready to paste)

Hackathon: Stellar Hacks: Full Orbit · Deadline 29 Dec 2026 20:00 UTC
Submitter: Ram Dan (solo) · GitHub: danipersonallll

---

## Project name

VaultWork

## Tagline (one line)

Verify the payment is locked before you start work: milestone escrow
on Stellar where nobody can take the money alone.

## Short description

VaultWork does one thing: it lets a freelancer verify the payment is
locked on-chain before starting work. The client locks XLM/USDC in
milestone escrow on Stellar, the freelancer checks the locked funds
through a shareable proof link, and nobody can take the money alone —
a solo attempt is rejected by the ledger itself. Approval releases
each milestone when both sides sign; an arbiter settles disputes.
Built for freelancers in Indonesia and other emerging markets who
routinely deliver work and then get ghosted or paid late. Try it live:
https://vaultwork-delta.vercel.app — demo video: https://youtu.be/L1gp_shO1eY

## Full description

### The problem

A $50–$500 gig across borders has no affordable trust layer. Freelancers
deliver first and pray; clients pay first and pray. Platform escrow takes
a cut, demands accounts on both sides, and often doesn't serve
Indonesian freelancers at all. The result: ghosting, late payment, and
work done for free.

### The solution

VaultWork does one thing: it lets a freelancer verify the payment is
locked on-chain before starting work, and guarantees nobody can take
it alone. That single promise is enforced four ways, chosen per gig — four
enforcement options for one product, not four products. The main
path is approval mode; the rest exist for gigs where a timer, a
contract, or per-second vesting fits better:

1. **Approval mode — 2-of-3 multisig.** An escrow account with master
   weight 0 and signers client / freelancer / arbiter, thresholds 2.
   Client + freelancer release early on approval, milestone by
   milestone. Client + arbiter refund if the freelancer ghosts.
   Freelancer + arbiter win a dispute. Nobody moves money alone — a
   single-signer attempt is rejected by the ledger (`tx_bad_auth`),
   proven on testnet.
2. **Time-lock mode — claimable balances.** Payment unlocks
   automatically at the milestone date; the freelancer claims inside
   the window, the client reclaims after it if the work never came.
   Early claims/reclaims are rejected by the ledger predicates.
3. **Soroban contract mode.** A deployed Soroban escrow contract with
   initialize / fund / approve_release / refund / dispute_resolve,
   milestone state on-chain, and events — for programmable rules and
   future automated dispute evidence.
   Contract ID (testnet): `CDRMF2K2RLZ4C2OFXC55UPQHLSMVQY2SOC4ZAW43LETKIOL26NQPXBN7`
4. **Streaming milestones — Soroban linear vesting.** A second
   contract where funds vest per second; the freelancer withdraws
   anytime, the client can cancel but only the unvested remainder
   returns. Proven three ways on testnet: 60 XLM/120s withdrawn
   mid-stream (36) and after (24); a cancelled stream (54.2 refunded,
   5.8 frozen-vested still paid); and a live 1,000 XLM/30-day stream
   ticking in the demo UI.
   Live stream contract: `CDCSEL6NNADCEO4DU3LUC4NIGMEBK3EZK4E24SYRADNJEQFWN27Z4ZDW`

Around the escrow, VaultWork closes the whole freelancer trust loop:

- **Shareable proof-of-funds link** — one URL showing the live locked
  amount, parties, and release rule, read straight from Horizon. The
  freelancer sees real money before starting; no screenshots, no trust.
- **Reputation receipt** — after settlement, a verifiable record
  (payment, memo, ledger, SHA-256 digest anyone can re-derive from
  Horizon) the freelancer can show the next client.
- **Your Freighter wallet IS the client** — one atomic transaction
  creates + locks down + funds the escrow, co-signed in your wallet
  (server pre-signs with the escrow master key, weight 0 after
  lockdown). Release/refund co-sign wallet + freelancer/arbiter; a
  wallet-only attempt is rejected by the ledger. One-click Friendbot
  funding + USDC trustline onboarding for fresh wallets. Proven
  end-to-end on testnet for XLM and USDC (`npm run smoke:v6`).
- **Delivery evidence anchoring** — the freelancer anchors a SHA-256
  fingerprint of the delivery bound to the escrow on-chain
  (manageData). Evidence stays off-chain; the hash + ledger timestamp
  make "I delivered" provable in a dispute, recomputable by anyone.
- **USDC + XLM** — Circle's official testnet USDC issuer by default
  (real trustline proven on testnet); a zero-account demo asset mode
  keeps the hosted demo one click for judges.
- **Agent API + autonomous agent demo** — every action is one REST
  call with an OpenAPI spec, and `scripts/agent-hire.mjs` runs the
  whole loop with no human clicks: an agent locks 100 test USDC,
  verifies proof-of-funds, checks delivery, releases payment
  (recorded run: setup tx `09eda40e…`, release tx `6343b27b…`).
- **Live FX quote** — XLM→USDC via Horizon mainnet path finding
  (read-only, labeled) plus an IDR estimate, so the freelancer sees
  what they actually receive (checked 2026-12-15: 100 XLM ≈ 11.88
  USDC ≈ Rp218,821, IDR labeled estimate; the quote moves live).
- **Bilingual UI (EN/ID)**, live demo, one-click deploy.

### How it works (60-second demo flow)

Open https://vaultwork-delta.vercel.app → create 3 testnet accounts →
lock 100 in approval escrow → copy the proof link and see the locked
funds live → press "try stealing it alone" and watch Stellar reject it →
anchor delivery evidence → approve and release a milestone → download
the reputation receipt. Or connect Freighter, fund it with one click,
and lock escrow as the client yourself. Every step links to its real
testnet transaction. Judges: `npm run verify` checks the live demo +
both contracts in one command.

### What's new

Escrow is not new; proof-before-work as the product is. The novel
combination is: a shareable live proof-of-funds link the freelancer
checks before starting, a wallet-as-client atomic create+lock+fund
transaction (secrets never leave the wallet), SHA-256 delivery-
evidence anchoring bound to the escrow, and a reputation receipt
anyone can re-derive from Horizon — built for off-platform gigs
(DMs, referrals, agents hiring humans) where today there is no
escrow at all.

### Stellar technology used

- Multisig accounts (signer weights + thresholds, master weight 0)
- Claimable balances with time predicates
- Two Soroban smart contracts (Rust, soroban-sdk) deployed on
  testnet: milestone escrow + streaming/vesting escrow (3 instances)
- Horizon mainnet path finding (strict-send) for live FX quotes,
  read-only
- Freighter wallet-as-client atomic escrow tx (multi-source ops,
  escrow-master pre-signature + wallet co-sign)
- manageData evidence anchoring (SHA-256 delivery fingerprint)
- Horizon API for live proof/receipt reads
- Circle USDC trustlines; Friendbot-funded testnet demo

### Proof it's real (testnet, verifiable)

- Live demo: https://vaultwork-delta.vercel.app
  (health: https://vaultwork-delta.vercel.app/api/health)
- Repo: https://github.com/danipersonallll/vaultwork
- Soroban contract: `CDRMF2K2RLZ4C2OFXC55UPQHLSMVQY2SOC4ZAW43LETKIOL26NQPXBN7`
  https://stellar.expert/explorer/testnet/contract/CDRMF2K2RLZ4C2OFXC55UPQHLSMVQY2SOC4ZAW43LETKIOL26NQPXBN7
- Full transaction log: DEMO.md in the repo — multisig milestones
  50/30 released + 20 arbiter-refunded, 250 USDC dispute release,
  wallet-co-signed 60 USDC milestone with proof link + receipt,
  time-lock claims/reclaims, Circle USDC trustline, and the rejected
  single-signer theft attempt.
- Judge quickstart: clone the repo, `npm ci`, `npm run verify`
  (read-only live check), `npm test`, `USDC_ISSUER=demo npm start`.
  AGENTS.md in the repo maps every claim to where judges can confirm
  it, lists the only two env vars (PORT, USDC_ISSUER), and states the
  honesty rules.
- 41 Node unit tests + 8+8 Soroban contract tests + live smoke
  scripts (`npm run smoke:v2`, `smoke:v3`, `smoke:v6`, `smoke:v7`) that re-run the
  whole lifecycle against testnet, `npm run verify` for one-command
  live checks, plus the autonomous agent-hire run.
- v6 wallet-client proof: atomic 100 XLM escrow lock tx `5c06b253…`,
  wallet-only release rejected (`tx_bad_auth`), evidence anchor tx
  `e89c1b51…`, 60 XLM wallet+freelancer release, 40 XLM wallet+arbiter
  refund, 250 USDC wallet-locked escrow — full hashes in DEMO.md.

- **Dispute flow + product polish (v7)** — full arbiter dispute UX/API:
  arbiter co-signs with the winning party, destination forced to the
  winner (arbiter can never pay themselves), wrong-party co-sign
  rejected before submission. Proven both outcomes on testnet,
  re-run 2026-12-15 (`npm run smoke:v7`, SMOKE V7 PASS):
  freelancer-wins release
  https://stellar.expert/explorer/testnet/tx/2f5a5e77c2887f239181d2061f3bc760c87b68ba232979c2ab1bfb91e42fa411
  client-wins refund
  https://stellar.expert/explorer/testnet/tx/2515be02b808c465736f4bd6818c647c0b3fc972818635ada59fa06bcf6c78ea
  Plus milestone templates (50/30/20, 30/70, thirds, quarters,
  stroop-exact), escrow dashboard with proof links, SSRF-safe webhook
  delivery (https public hosts only), and a mainnet-readiness dry-run
  (config validated, not enabled, no mainnet tx).
- **Why Stellar, sourced:** Fiverr freelancers earn 80% of the purchase
  amount with a 14-day clearing period; Stellar's minimum inclusion fee
  is 100 stroops (0.00001 XLM) per operation and ledgers close ~every
  5 seconds. Grand View Research values freelance platforms at
  USD 6.4B (2025) → USD 24.2B (2033). Sources linked in README,
  accessed 2026-12-14/15.

### Honest limitations

Testnet only (no mainnet path enabled; primitives are identical on
mainnet). The FX quote is a labeled mainnet price read — no mainnet
transaction is sent — and the agent demo's delivery check is a
simulated hash match while its escrow transactions are real. The hosted demo uses a runtime-issued test USDC so judges
skip the Circle faucet captcha; the code default is Circle's real
testnet issuer. The arbiter is a trusted party by design in approval
mode. AI assistance was used during the hackathon window and is
disclosed in the repo.

### Roadmap

IDR on/off-ramp guidance for Indonesian freelancers cashing out USDC;
Soroban-automated dispute evidence; agent SDK; mainnet launch with
Circle USDC and a vetted arbiter pool. (Streaming milestones shipped.)

## Demo video

https://youtu.be/L1gp_shO1eY (97s, 1080p, unlisted; flow shown executed for real on testnet during capture)

## Links for the form

- Live demo: https://vaultwork-delta.vercel.app
- GitHub: https://github.com/danipersonallll/vaultwork
- Contract (testnet): CDRMF2K2RLZ4C2OFXC55UPQHLSMVQY2SOC4ZAW43LETKIOL26NQPXBN7
- Streaming contract (testnet): CDCSEL6NNADCEO4DU3LUC4NIGMEBK3EZK4E24SYRADNJEQFWN27Z4ZDW

## Suggested tracks / categories

Payments & remittances · DeFi / escrow · Consumer / freelancer tools ·
AI agents (agent API). Pick whatever the form offers closest to these.

## Team

Ram Dan — solo builder, Indonesia. GitHub: danipersonallll.
