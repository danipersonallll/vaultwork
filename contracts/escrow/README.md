# VaultWork escrow contract (Soroban)

A real Soroban smart contract implementing VaultWork's milestone escrow:
the client locks the full payment up front, the freelancer verifies the
money is locked before starting, and each milestone is settled exactly
once — released to the freelancer, refunded to the client, or decided by
an arbiter in a dispute. Nobody can move the money alone outside those
rules.

One deployed instance = one gig. Source: [`src/lib.rs`](src/lib.rs),
tests: [`src/test.rs`](src/test.rs). Live testnet deployment proof
(contract ID, transaction hashes, reproduction commands):
[`DEPLOYMENT.md`](DEPLOYMENT.md).

## Interface

| Function | Who can call | Effect |
|---|---|---|
| `initialize(client, freelancer, arbiter, token, total_amount, milestone_amounts)` | client (auth required) | One-time setup. Milestones must be non-empty, positive, and sum exactly to `total_amount`; all three parties must be distinct. |
| `fund()` | client | Transfers `total_amount` of `token` from the client into the contract. One-shot — a second `fund()` is rejected. |
| `approve_release(caller, milestone_index)` | client **or** arbiter | Pays that milestone to the freelancer. Arbiter path covers a client who ghosts after delivery. |
| `refund(caller, milestone_index)` | arbiter **or** freelancer | Pays that milestone back to the client (arbiter decision, or freelancer voluntarily giving it back). The client can never refund itself. |
| `dispute_resolve(milestone_index, to_freelancer)` | arbiter only | Settles a disputed milestone to either side. |
| `get_state()` | anyone (view) | Parties, token, total, `funded` flag, and every milestone's amount + `released`/`refunded` flags. |

`token` is any Soroban token contract — in the testnet deployment it is
the native XLM Stellar Asset Contract; a USDC SAC works identically
(the freelancer needs a trustline for non-native assets, same as the
multisig mode).

Every settlement goes through one internal `settle()` choke point that
checks and sets the milestone's flags before transferring, so
double-release / release-after-refund is impossible. Errors are a typed
`contracterror` enum (`Unauthorized`, `MilestoneAlreadySettled`,
`NotFunded`, …). Events are emitted for `init`, `fund`, `release`,
`refund`, and `dispute`. Instance storage TTL is extended on every
mutating call.

## Trust model

- **Client** trusts that locked funds can only leave per the rules above:
  to the freelancer on their own approval, or by arbiter decision.
- **Freelancer** can verify the full amount is locked (`get_state` +
  token balance of the contract) before doing any work, and cannot be
  stiffed by a disappearing client if the arbiter releases.
- **Arbiter** is trusted to judge disputes honestly, but is constrained:
  they can only route each milestone to the client or the freelancer —
  never to themselves or a third party, never twice.
- **Contract** holds the funds; there is no admin key, no upgrade
  function, and no way to change parties, amounts, or token after
  `initialize`.

## How it complements the other VaultWork modes

VaultWork already ships two ledger-primitive modes (see the repo README):
2-of-3 multisig approval escrow and claimable-balance time-lock escrow.
This contract is a third mode for gigs where the rules should be enforced
by code rather than by co-signing:

- **vs multisig:** no co-signing choreography per release — the client
  approves a milestone with one call, and partial/milestone state is
  tracked on-chain in `get_state()` instead of being reconstructed from
  payment history. The arbiter can settle alone in a dispute instead of
  needing one side to co-sign.
- **vs claimable balances:** release is approval-based (pay when the work
  is accepted, not only at a fixed date), milestones live in one
  contract with one funding transaction, and there is a real dispute
  path instead of pure time expiry.
- The multisig/claimable modes remain the zero-deployment-risk option
  (pure ledger primitives); the contract mode trades a deployment step
  for richer, self-describing state and single-signature approvals —
  which also makes it the easiest mode for agents to drive
  programmatically (one invoke per action, state readable in one call).

## Build & test

```bash
rustup target add wasm32v1-none
cargo test
stellar contract build        # or: cargo build --target wasm32v1-none --release
```

Requires soroban-sdk 30 and stellar-cli 30 (see `DEPLOYMENT.md` for the
exact versions used for the testnet deployment).
