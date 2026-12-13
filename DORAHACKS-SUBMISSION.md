# VaultWork — DoraHacks submission package (ready to paste)

Hackathon: Stellar Hacks: Full Orbit · Deadline 29 Dec 2026 20:00 UTC
Submitter: Ram Dan (solo) · GitHub: danipersonallll

---

## Project name

VaultWork

## Tagline (one line)

Milestone escrow on Stellar that protects freelancers: the client locks
payment on-chain before work starts, nobody can move it alone, and
approval releases it in seconds for a fraction of a cent.

## Short description

Freelancers — especially in Indonesia and other emerging markets —
routinely deliver work and then get ghosted or paid late. Clients fear
the opposite: paying up front for work that never arrives. VaultWork
closes that trust gap with pure Stellar primitives: the client locks
XLM/USDC in escrow before work begins, the freelancer verifies the money
is real through a shareable proof link, and the funds release by
milestone when both sides sign — or an arbiter settles a dispute. A
single party trying to take the money alone is rejected by the ledger
itself. Try it live: https://vaultwork-delta.vercel.app — demo video: https://youtu.be/I31dGtpfXxg

## Full description

### The problem

A $50–$500 gig across borders has no affordable trust layer. Freelancers
deliver first and pray; clients pay first and pray. Platform escrow takes
a cut, demands accounts on both sides, and often doesn't serve
Indonesian freelancers at all. The result: ghosting, late payment, and
work done for free.

### The solution

VaultWork is milestone escrow built from three Stellar primitives,
chosen per gig:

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
   Contract ID (testnet): `CBTL7SC7WYESYRRKKB3ZFEVYXBYVEZFUEVYTHOAVZJWGKDEIOWEJ4URV`

Around the escrow, VaultWork closes the whole freelancer trust loop:

- **Shareable proof-of-funds link** — one URL showing the live locked
  amount, parties, and release rule, read straight from Horizon. The
  freelancer sees real money before starting; no screenshots, no trust.
- **Reputation receipt** — after settlement, a verifiable record
  (payment, memo, ledger, SHA-256 digest anyone can re-derive from
  Horizon) the freelancer can show the next client.
- **Freighter wallet signing** — the server builds unsigned XDR, the
  wallet signs on-device; secrets never leave the device.
- **USDC + XLM** — Circle's official testnet USDC issuer by default
  (real trustline proven on testnet); a zero-account demo asset mode
  keeps the hosted demo one click for judges.
- **Agent API** — every action is one REST call with an OpenAPI spec,
  so AI agents that hire humans (or other agents) get the same
  anti-stiffing guarantee programmatically.
- **Bilingual UI (EN/ID)**, live demo, one-click deploy.

### How it works (60-second demo flow)

Open https://vaultwork-delta.vercel.app → create 3 testnet accounts →
lock 100 in approval escrow → copy the proof link and see the locked
funds live → press "try stealing it alone" and watch Stellar reject it →
approve and release a milestone → download the reputation receipt.
Every step links to its real testnet transaction.

### Stellar technology used

- Multisig accounts (signer weights + thresholds, master weight 0)
- Claimable balances with time predicates
- Soroban smart contract (Rust, soroban-sdk) deployed on testnet
- Freighter wallet XDR signing flow
- Horizon API for live proof/receipt reads
- Circle USDC trustlines; Friendbot-funded testnet demo

### Proof it's real (testnet, verifiable)

- Live demo: https://vaultwork-delta.vercel.app
  (health: https://vaultwork-delta.vercel.app/api/health)
- Repo: https://github.com/danipersonallll/vaultwork
- Soroban contract: `CBTL7SC7WYESYRRKKB3ZFEVYXBYVEZFUEVYTHOAVZJWGKDEIOWEJ4URV`
  https://stellar.expert/explorer/testnet/contract/CBTL7SC7WYESYRRKKB3ZFEVYXBYVEZFUEVYTHOAVZJWGKDEIOWEJ4URV
- Full transaction log: DEMO.md in the repo — multisig milestones
  50/30 released + 20 arbiter-refunded, 250 USDC dispute release,
  wallet-co-signed 60 USDC milestone with proof link + receipt,
  time-lock claims/reclaims, Circle USDC trustline, and the rejected
  single-signer theft attempt.
- 19 unit tests + live smoke scripts (`npm run smoke:v2`, `smoke:v3`)
  that re-run the whole lifecycle against testnet.

### Honest limitations

Testnet only (no mainnet path enabled; primitives are identical on
mainnet). The hosted demo uses a runtime-issued test USDC so judges
skip the Circle faucet captcha; the code default is Circle's real
testnet issuer. The arbiter is a trusted party by design in approval
mode. AI assistance was used during the hackathon window and is
disclosed in the repo.

### Roadmap

IDR on/off-ramp guidance for Indonesian freelancers cashing out USDC;
Soroban-automated dispute evidence and streaming milestones; agent SDK;
mainnet launch with Circle USDC and a vetted arbiter pool.

## Demo video

vaultwork-demo.mp4 (94s, 1080p — upload to YouTube unlisted and paste link here; flow shown executed for real on testnet during capture)

## Links for the form

- Live demo: https://vaultwork-delta.vercel.app
- GitHub: https://github.com/danipersonallll/vaultwork
- Contract (testnet): CBTL7SC7WYESYRRKKB3ZFEVYXBYVEZFUEVYTHOAVZJWGKDEIOWEJ4URV

## Suggested tracks / categories

Payments & remittances · DeFi / escrow · Consumer / freelancer tools ·
AI agents (agent API). Pick whatever the form offers closest to these.

## Team

Ram Dan — solo builder, Indonesia. GitHub: danipersonallll.
