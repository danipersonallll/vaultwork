# VaultWork escrow — testnet deployment proof

> **Current live instance (v2, hardened, 2026-12-14):**
> `CDRMF2K2RLZ4C2OFXC55UPQHLSMVQY2SOC4ZAW43LETKIOL26NQPXBN7`
> ([stellar.expert](https://stellar.expert/explorer/testnet/contract/CDRMF2K2RLZ4C2OFXC55UPQHLSMVQY2SOC4ZAW43LETKIOL26NQPXBN7)) —
> this is the contract the live demo reads (`GET /api/contract`).
> Details in "v2 deployment" at the bottom. The v1 instance documented
> first below is historical proof and is no longer the live one.

Deployed and exercised on **Stellar testnet** on 2026-12-13 (UTC): contract
deployed, initialized with 3 milestones of 10 XLM each (native XLM SAC),
funded with 30 XLM by the client, milestone 0 released to the freelancer.
Milestones 1–2 (20 XLM) remain locked in the contract at time of writing.
Testnet only — no real funds, and the throwaway testnet keys used are not
in this repo.

## Contract

- **Contract ID:** `CBTL7SC7WYESYRRKKB3ZFEVYXBYVEZFUEVYTHOAVZJWGKDEIOWEJ4URV`
  ([stellar.expert](https://stellar.expert/explorer/testnet/contract/CBTL7SC7WYESYRRKKB3ZFEVYXBYVEZFUEVYTHOAVZJWGKDEIOWEJ4URV) ·
  [Stellar Lab](https://lab.stellar.org/r/testnet/contract/CBTL7SC7WYESYRRKKB3ZFEVYXBYVEZFUEVYTHOAVZJWGKDEIOWEJ4URV))
- **Wasm hash:** `64eceff1aab259e5e6f94f6377d04702c945930238104cc47342164c985897b4`
  (8,160 bytes optimized, target `wasm32v1-none`)
- **Token:** native XLM Stellar Asset Contract
  `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`
- **Terms:** total 300,000,000 stroops (30 XLM), milestones
  `[100000000, 100000000, 100000000]` (10 XLM each)

Parties (throwaway testnet accounts, friendbot-funded):

- Client: `GAJBVCMMXYI2YCOCQUACIIFSHHR3A6425DZQ3VTINANRPORKNLS7C3AX`
- Freelancer: `GBRZGGHNKH7DK2FU4WX5IWXSGKDVPWAWXKB7Y7HRTLML4T4ETO3VR6C4`
- Arbiter: `GC7JPF24YLDJ4DIZSU6SSRZWA7UQSO6TD62EJX7WFCYG4DYU563Q73SY`

## Transactions

| Step | Tx hash |
|---|---|
| Friendbot: fund client | [`cf3c467ce180ae67b1fff93f3c64594e862f3575031e9626bbdbff69dad8cf2a`](https://stellar.expert/explorer/testnet/tx/cf3c467ce180ae67b1fff93f3c64594e862f3575031e9626bbdbff69dad8cf2a) |
| Friendbot: fund freelancer | [`9e8b0e2f2b4fdca8d5c7d3860470c900792c8fe02f2949f5b985dfaa8d1e3b72`](https://stellar.expert/explorer/testnet/tx/9e8b0e2f2b4fdca8d5c7d3860470c900792c8fe02f2949f5b985dfaa8d1e3b72) |
| Friendbot: fund arbiter | [`d3d549e5895bd0b48bec6e3f90753439c6703ca518253c34ded6701296c90762`](https://stellar.expert/explorer/testnet/tx/d3d549e5895bd0b48bec6e3f90753439c6703ca518253c34ded6701296c90762) |
| Upload WASM | [`ce999d486a07092bd386d72dd5f410211634b14c8cb4eced9d4355c6ed938cc8`](https://stellar.expert/explorer/testnet/tx/ce999d486a07092bd386d72dd5f410211634b14c8cb4eced9d4355c6ed938cc8) |
| Deploy contract instance | [`1eea62d45100f4c2e4fab82e8d737f78b7c3dbdad373edad275fad0fed4032ce`](https://stellar.expert/explorer/testnet/tx/1eea62d45100f4c2e4fab82e8d737f78b7c3dbdad373edad275fad0fed4032ce) |
| `initialize(...)` | [`cc5340c3afa03867bc2e036f5b96c8fdc89268aa57a6bd1b130a26b368569e18`](https://stellar.expert/explorer/testnet/tx/cc5340c3afa03867bc2e036f5b96c8fdc89268aa57a6bd1b130a26b368569e18) |
| `fund()` — 30 XLM client → contract | [`127c6c894ed41b2657164427723748d79bc3f095cb4f6e6d3559c11559dbeaa0`](https://stellar.expert/explorer/testnet/tx/127c6c894ed41b2657164427723748d79bc3f095cb4f6e6d3559c11559dbeaa0) |
| `approve_release(client, 0)` — 10 XLM contract → freelancer | [`8ba36e5059c155ffff43aa9dfa64c558d4a07a49e3479b6f8ab2aeb908525cca`](https://stellar.expert/explorer/testnet/tx/8ba36e5059c155ffff43aa9dfa64c558d4a07a49e3479b6f8ab2aeb908525cca) |

Verified after the release:

- `get_state()` → `funded: true`, milestone 0 `released: true`,
  milestones 1–2 unsettled, total `300000000`.
- Contract XLM balance: `200000000` stroops (20 XLM still locked).
- Freelancer balance: 10,010.0000000 XLM (10,000 friendbot + 10 released).
- Re-running `approve_release(client, 0)` is rejected in simulation with
  `Error(Contract, #9)` = `MilestoneAlreadySettled` — double-release is
  impossible on-chain, not just in unit tests.

## Toolchain versions

- soroban-sdk `30.0.0`
- stellar-cli `30.0.1` (prebuilt release binary)
- rustc `1.100.1`, target `wasm32v1-none`
- Unit tests: `cargo test` → **7 passed, 0 failed** (full
  fund→release→dispute→refund flow, double-release, unauthorized
  release/refund, missing-auth, voluntary refund + arbiter release,
  not-funded/double-fund/bad-index guards, initialize validation).

## Reproduce

```bash
# Toolchain
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal
rustup target add wasm32v1-none
# stellar-cli: prebuilt binary from github.com/stellar/stellar-cli releases (v30.0.1),
# or: cargo install --locked stellar-cli

cd contracts/escrow
cargo test
stellar contract build
# -> target/wasm32v1-none/release/vaultwork_escrow.wasm
#    Wasm Hash: 64eceff1aab259e5e6f94f6377d04702c945930238104cc47342164c985897b4

# Throwaway testnet identities (keys stay in ~/.config/stellar, never commit them)
stellar keys generate vw-client     --network testnet --fund
stellar keys generate vw-freelancer --network testnet --fund
stellar keys generate vw-arbiter    --network testnet --fund

# Deploy (prints the contract ID)
stellar contract deploy \
  --wasm target/wasm32v1-none/release/vaultwork_escrow.wasm \
  --source-account vw-client --network testnet --alias vaultwork-escrow

CID=<contract id from deploy>
CLIENT=$(stellar keys address vw-client)
FREE=$(stellar keys address vw-freelancer)
ARB=$(stellar keys address vw-arbiter)
TOKEN=$(stellar contract id asset --asset native --network testnet)
# TOKEN = CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC

# Initialize: 30 XLM total, three 10 XLM milestones (i128 args as JSON strings)
stellar contract invoke --id $CID --source-account vw-client --network testnet -- \
  initialize --client $CLIENT --freelancer $FREE --arbiter $ARB --token $TOKEN \
  --total-amount 300000000 --milestone-amounts '["100000000","100000000","100000000"]'

# Fund the full total into the contract
stellar contract invoke --id $CID --source-account vw-client --network testnet -- fund

# Release milestone 0 to the freelancer
stellar contract invoke --id $CID --source-account vw-client --network testnet -- \
  approve_release --caller $CLIENT --milestone-index 0

# Inspect state (read-only simulation)
stellar contract invoke --id $CID --source-account vw-client --network testnet \
  --send=no -- get_state
```

Note: the deployment above was run from a sandbox whose egress proxy the
stellar CLI does not pick up, so RPC calls were relayed through a local
forwarder to `https://soroban-testnet.stellar.org` and friendbot was
called with `curl`. On a normal machine the commands above work as-is
with `--network testnet`.

## v2 deployment (hardened, 2026-12-14)

Bug-hunt hardening redeploy: TTL extended to ~173 days + permissionless
`bump_ttl`, checks-effects-interactions in `fund`, token-must-not-be-a-party
validation, milestone count capped at 50. Same demo state as v1
(30 XLM, 3×10 milestones, milestone 0 released, 20 XLM locked).

- **Contract ID:** `CDRMF2K2RLZ4C2OFXC55UPQHLSMVQY2SOC4ZAW43LETKIOL26NQPXBN7`
- Deploy tx: `52e50d0fcb138e2072319218e726b7d9db0acf497b10dcc85cfed42e986fc4dc`
- `initialize` tx: `170e1a868f4492aa8d4022f6f926be78a09713129f3431b69e61f5ea998dbcce`
- Parties: client `GC5KAFFMW5T6JIBHLS2VL35KOFHBXGTLMU4Z27OVJ4QTXC2QT5BCEQYD`,
  freelancer `GD2U32JUYU7H56TPW7P63OXFWI4FAP6AEMDGBTIMKXIYBWUZEGBO7MY4`,
  arbiter `GCS5PBLDQ54K2IPLNVGXFUCDCANENEGERJL475PPONNQFTCIXPN4AUUL`
- Unit tests: `cargo test` → **8 passed** (adds hardening test).
- The v1 instance above remains on testnet as historical proof.
