# TahanDulu — live testnet proof

All transactions below are real Stellar **testnet** transactions, verifiable
on any testnet explorer, e.g.
`https://stellar.expert/explorer/testnet/tx/<hash>` or
`https://horizon-testnet.stellar.org/transactions/<hash>`.

Run: `npm run smoke` on 2026-12-13 (full lifecycle, ~100 s).

- Client: `GD2THUNMGBPHCFP5ODOWXUQGSF64QNYPPFNMX37DDULGCTP7D3IYUKGT`
- Freelancer: `GDBBRHCLKJSO4VVHITHCFKBZSZF2ZBLEZYSLXQP2PLR5V6R5WL3DNUVK`
  (both Friendbot-funded, 10,000 testnet XLM each)

## Escrow A — freelancer claims inside the window (25 XLM)

- Create: `5b733e1acee8a1129a402584967008d685c17e51d821e0efefc46d65036d4c20`
- Claimable balance ID: `00000000ee49a1d013e69ad52f49d2b765d0321f9e8ebf10fe5c09a168254245e50d772b`
- Early claim attempt (before unlock): rejected by the ledger predicates ✔
- Claim after unlock: `3d5d1a676525d330f15fd3b2018db0ebcc52db195af50778e94fcc30403d59e6`
- Status after claim: balance gone (settled) ✔

## Escrow B — freelancer ghosts, client reclaims (40 XLM)

- Create: `145370066885aa734f30c6c6481421b1bcf187ad8bc286af2babdf09dc5728d9`
- Claimable balance ID: `00000000f05677d171df965f6302a718b9c69dab03e33e08b5f238593c1c5efc890e91f4`
- Early reclaim attempt (window still open): rejected by the ledger predicates ✔
- Reclaim after window closed: `d75548f895bc7a51d39ee00330edd1174011976b52e4aa1e6840c2d23c915954`

Final balances: client `9974.9999600` XLM, freelancer `10024.9999800` XLM
(10,000 start − 25 − 40 + 40 reclaimed for client; +25 claimed for freelancer;
difference is network fees).

## REST API flow (separate run, same day)

- Create escrow via `POST /api/escrows`:
  `a633e981f6eeee4635eed151320ec0ca1c9c527ff288fa1e471db71b266ede07`
  (balance `00000000836f8dbbbc0eecf798841500b7fc43a93f53c71ebde2ad1d86931d7035abcfeb`)
- Claim via `POST /api/escrows/:id/claim`:
  `8fab879b32ef868810a0420468ec2943e6da3ea6aea14d2ab714d877b9ddf047`
