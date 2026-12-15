# VaultWork streaming milestone escrow (Soroban)

Funds vest **linearly per second** between `start_time` and `end_time`.
The freelancer withdraws the vested amount at any moment; the client
can cancel, but only the **unvested** remainder is refunded — vested
money stays withdrawable forever. Double-withdraw is structurally
impossible (the withdrawn counter updates before the transfer).

```rust
initialize(client, freelancer, token, total_amount, start_time, end_time)
fund()          // client deposits the full total, one-shot
withdraw()      // freelancer pulls vested-minus-withdrawn, anytime
cancel()        // client refunds unvested, vesting freezes
vested_amount() // live vesting number
get_state()     // full state incl. vested/withdrawable/unvested
```

## Test

```bash
cargo test   # 8 tests: vesting math, partial withdraw, double-withdraw
             # rejection, cancel split, cancel-before-start, guards,
             # initialize validation, hardening
```

## Build + deploy (testnet)

```bash
stellar contract build
stellar contract deploy \
  --wasm target/wasm32v1-none/release/vaultwork_streaming.wasm \
  --source-account <client> --network testnet

CID=<contract id>
TOKEN=$(stellar contract id asset --asset native --network testnet)
NOW=$(date -u +%s)
stellar contract invoke --id $CID --source-account <client> --network testnet -- \
  initialize --client $CLIENT --freelancer $FREE --token $TOKEN \
  --total-amount 600000000 --start-time $NOW --end-time $((NOW+120))
stellar contract invoke --id $CID --source-account <client> --network testnet -- fund
# 45 seconds later, mid-stream:
stellar contract invoke --id $CID --source-account <freelancer> --network testnet -- withdraw
stellar contract invoke --id $CID --source-account <client> --network testnet -- get_state
```

Deployment proof (contract IDs + tx hashes): [DEPLOYMENT.md](DEPLOYMENT.md).
Live vesting counter: the demo UI streaming card, backed by `GET /api/stream`.
