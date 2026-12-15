# VaultWork streaming escrow — testnet deployment proof

> **Current live instance (v2, hardened, 2026-12-14):**
> `CDCSEL6NNADCEO4DU3LUC4NIGMEBK3EZK4E24SYRADNJEQFWN27Z4ZDW`
> ([stellar.expert](https://stellar.expert/explorer/testnet/contract/CDCSEL6NNADCEO4DU3LUC4NIGMEBK3EZK4E24SYRADNJEQFWN27Z4ZDW)) —
> this is the stream the live demo counter reads (`GET /api/stream`).
> Details in "v2 live stream" at the bottom. The three v1 instances
> documented first below are historical proof (completed proof stream,
> cancelled stream, first live stream).

Deployed and exercised on **Stellar testnet** on 2026-12-14 (WIB):
three instances of the same WASM — a completed 120-second proof
stream, a cancelled stream proving the cancel split, and a live
30-day stream that powers the ticking counter in the demo UI
(`GET /api/stream`). Testnet only — no real funds, and the throwaway
testnet keys used are not in this repo.

- **Wasm hash:** `8fef26394e6ac1fbbcbf756e23d62c8d8d5e5603ee207d40dbeb49f8edf79307`
  (10,477 bytes optimized, target `wasm32v1-none`)
- **Upload WASM tx:** `596deb4e03a2c1d48fb167fbd6c4a436b20b0db2b4e2dff630b913d789cf56b5`
- **Token:** native XLM Stellar Asset Contract
  `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`
- **Client:** `GAJBVCMMXYI2YCOCQUACIIFSHHR3A6425DZQ3VTINANRPORKNLS7C3AX`
- **Freelancer:** `GBRZGGHNKH7DK2FU4WX5IWXSGKDVPWAWXKB7Y7HRTLML4T4ETO3VR6C4`

## 1. Proof stream — 60 XLM over 120 seconds, withdrawn mid-stream and after

Contract: [`CBV467EBT2HCW2PIVMGYAR2AVJHOLQJU7EKCARHCG4ZTS4DSBFTV73ZH`](https://stellar.expert/explorer/testnet/contract/CBV467EBT2HCW2PIVMGYAR2AVJHOLQJU7EKCARHCG4ZTS4DSBFTV73ZH)
(0.5 XLM/second, window `1797191925`–`1797192045`)

| Step | Tx hash |
|---|---|
| Deploy | `0288029675830346be96eb3d9836d39899c723348cb571a86ea5ccf8d1458277` |
| `initialize(...)` 60 XLM / 120s | `bc2be8bde66544bc88d99c3f7c6b2fe253ee185e2f19c0c43ad4d1167c614eec` |
| `fund()` — 60 XLM client → contract | `8a48ed9c5a6f36427f68f259f88349a23bdc5c14669d72a1d38abb0a21e876d3` |
| `withdraw()` mid-stream — **36 XLM** to freelancer (72s vested × 0.5) | `c5eb5be520ffe0eb03c3271ef3273f53ffc90b938270685d037e598a0449cb32` |
| `withdraw()` after end — remaining **24 XLM** | `3b3d8eedc6f48a42f2fe9ba3678f21b4764bba07d715e6931724e0910b93166c` |

Final state: vested 60, withdrawn 60, withdrawable 0, unvested 0.

## 2. Cancel stream — 60 XLM over 600 seconds, cancelled early

Contract: [`CAHRQ2YAJKA4GS57F5CSMCLWFLIIOSRNNR2FLXPSWSBGRSYOEXNHXXCZ`](https://stellar.expert/explorer/testnet/contract/CAHRQ2YAJKA4GS57F5CSMCLWFLIIOSRNNR2FLXPSWSBGRSYOEXNHXXCZ)
(0.1 XLM/second, window `1797192084`–`1797192684`)

| Step | Tx hash |
|---|---|
| Deploy | `c2c8fe4eb5f19e1147cfa3e749ec22fe9b81f0d90a7eaf384a0f6f0afd6b96fb` |
| `initialize(...)` 60 XLM / 600s | `ec251650d16bd1f66e3c63495d13e5501706b6dad69edf7372e7124b6969fb67` |
| `fund()` — 60 XLM client → contract | `01dfee30c2f05d3f1d0cb7b816d9dd663be8af84c3e9ec5444c305c402829bb9` |
| `cancel()` — **54.2 XLM unvested refunded** to client, 5.8 vested frozen | `9197af88b98de45122dc6d1e856b2b990c403fb9dabc3e6480358521d4c9977e` |
| `withdraw()` after cancel — frozen **5.8 XLM** to freelancer | `238c5ed5b5959ab3b4d28ba302bb4488ccb7ccc2e5a74074db4e9b25f913590c` |

Final state: cancelled, frozen vested 5.8, refunded 54.2, withdrawn 5.8 —
the client could not claw back vested money, and vesting stayed frozen.

## 3. Live demo stream — 1,000 XLM over 30 days (powers the UI counter)

Contract: [`CBKRTKHYD5LTYEQ7AXIGMF6NTJYXL4WCJFRKTBGZJP2VS4ZXKTINRHCM`](https://stellar.expert/explorer/testnet/contract/CBKRTKHYD5LTYEQ7AXIGMF6NTJYXL4WCJFRKTBGZJP2VS4ZXKTINRHCM)
(window `1797192174`–`1799784174`, ≈0.0003858 XLM/second)

| Step | Tx hash |
|---|---|
| Deploy | `a5058231d74713f4fbdec7aa269aeb99f46df29a5c9aead265ac5ae9bde1d84b` |
| `initialize(...)` 1,000 XLM / 30 days | `8c50dfe4e59e19a054106a3e9f69eeb3f027c23deaa048f1ede9da676d5b4aea` |
| `fund()` — 1,000 XLM client → contract | `1b9520de962540d0b2054bc8ae095f785246789ce00c6ce4801f301d9b5a1edb` |

Live state: `GET https://vaultwork-delta.vercel.app/api/stream` —
vested/withdrawable tick up every second until 2027-01-12.

## Toolchain

- soroban-sdk `30.0.0`, stellar-cli `30.0.1`, rustc `1.100.1`,
  target `wasm32v1-none`
- Unit tests at v1 deployment: `cargo test` → **7 passed, 0 failed**
  (8 after the v2 hardening; vesting math,
  partial withdraw, double-withdraw rejection, cancel split,
  cancel-before-start, guards, initialize validation)

Reproduce: see [README.md](README.md) in this folder. Note: the
deployment above was run from a sandbox whose egress proxy the
stellar CLI does not pick up, so RPC calls were relayed through a
local forwarder to `https://soroban-testnet.stellar.org`. On a
normal machine `--network testnet` works as-is.

## v2 live stream (hardened, 2026-12-14)

Bug-hunt hardening redeploy: TTL ~173 days + permissionless `bump_ttl`,
checks-effects-interactions in `fund`, token-must-not-be-a-party,
already-ended windows rejected, overflow-safe vesting math. The proof and
cancel instances above remain valid historical proof; the live UI counter
now runs on this instance (1,000 XLM / 30 days).

- **Contract ID:** `CDCSEL6NNADCEO4DU3LUC4NIGMEBK3EZK4E24SYRADNJEQFWN27Z4ZDW`
  (window `1797194885`–`1799786885`)
- `initialize` tx: `535437b7748a9a3265330f5230612cd81bef8d562176add23cfd0e888e07840e`
- `fund` tx: `61fa71ae8fbdcaca6d38f8469a7c71b935f9e3a0b02633bf233cabaecf554e03`
- Parties: client `GC5KAFFMW5T6JIBHLS2VL35KOFHBXGTLMU4Z27OVJ4QTXC2QT5BCEQYD`,
  freelancer `GD2U32JUYU7H56TPW7P63OXFWI4FAP6AEMDGBTIMKXIYBWUZEGBO7MY4`
- Unit tests: `cargo test` → **8 passed** (adds hardening test).
