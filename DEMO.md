# VaultWork — live testnet proof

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

## v2 — approval mode (2-of-3 multisig) + USDC + milestones

Run: `node scripts/smoke-v2.js` on 2026-12-13. All real testnet txs,
verifiable at `https://stellar.expert/explorer/testnet/tx/<hash>`.

- Client: `GCOFTAE2F63E3FV2TTV4MG4BEOB4UDIZ57OIQSUZJ2UMEUVKF5UIZ2QF`
- Freelancer: `GBY4QWCJTJPIBUQRYRBAYE3CKHG3P3D5TAI7YMKPS2UCV3TJUSA3VI63`
- Arbiter: `GDVKZUI5PK2EUE5OKR5YR744X6X5QQ4LVRJ2B6XLYE7NMUBTZ74KJI3W`
- Demo USD issuer: `GDYLZ52DISVVAXAIRJSBAURLRAEQOD33R5SQJCXAXQ752AXQAW5M56A2`
  (test asset code `USDC`, issued at runtime — see README for why)

### Approval escrow, 100 XLM, milestones 50/30/20

- Escrow account: `GBNVLROMGCWA5XOCGM6PC4F2NSLTU66L3XCE5VYS2PWKZB5KMWYXZRWY`
  (master weight 0, signers client/freelancer/arbiter weight 1, thresholds 2)
- Create: `92e7a89485ddd8549ecd48f0760a9856054a46b97706f8344f375cfdf18e3e68`
- Setup (signers + thresholds + master 0): `ed7d9cb3962454a30eea7ab73b435dc9b09fb546dcc2cc7039d8bf2b2cd3a30a`
- Single-signer release attempt: rejected by ledger (`tx_bad_auth`) ✔
- Milestone 1, 50 XLM early release (client+freelancer): `308cf90e490ff2183e06be6af8a3439fb18fad8f263f2133b6dd2aa108aac7b7`
- Milestone 2, 30 XLM release (client+freelancer): `f241a747434ae5ba726bb0c0edcac69e3ace3cf14f5214d8129ea33ef1d44707`
- Milestone 3, 20 XLM refund (client+arbiter): `5566186ef8fafe7ce8d1ff63874b25a5e84be3c1b6d8af9db626e4dafab62714`

### Approval escrow, 250 USDC, dispute release

- Issue 1,000 test USDC to client: `93cc6405b613f545c24f56c1ee8c66111813e731e73ee2a74c0fb31ebfd9a052`
- Escrow account: `GALJV5PUORNFLVKUEZBAW3UJHBC3CNIOKTGAEF4YL6WWTDPKUNPX2CEP`
- Create: `7e6303cbf3426b2cba70e0e50f46e8fdfbb11613bd575c8bd10d86a6fdda2c2c`
- Setup (trustline + signers + thresholds): `e045f8587c9b3dff7f656f0bef39a647303d213bcc46c4a5d234db7516feac53`
- Fund 250 USDC: `d2fcade7cbc6cb185c382da111bf18b1c56fb7ea682a426b605272dbe682392d`
- Dispute release 250 USDC (freelancer+arbiter): `17f196e829725cdef5b84924501c7c80938f8804c84a4a42fe7f1b8363563c6a`

### Time-lock escrow, 75 USDC

- Balance ID: `0000000020d7696be7e4b33e0e4899d55c904a61f1660e9fb09f585c614e7efd44023071`
- Create: `f43e78e77cbbf3afaaff83f5ef20ebe60d5dddd6aa2f26c581889f00b3f0436f`
- Freelancer claim after unlock: `2a695127632d048bcc75400c52e4fca3ac0a24d87db8779d26d4aaac535730be`

Final balances check out: client 675 USDC (1,000 − 250 − 75),
freelancer 325 USDC (250 + 75) and +80 XLM of milestones.

## v3 — wallet signing, proof links, receipts, Circle USDC trustline

Run: `npm run smoke:v3` on 2026-12-13. Boots the real server
(`USDC_ISSUER=demo`), drives everything over HTTP. Wallet signing is
exercised exactly as Freighter does it: server builds unsigned XDR,
the party signs the envelope client-side (local keypair standing in
for the extension), signed XDR returns for co-sign + submit.

- Client: `GBECMBG4LDTLK5G7BKK6ZWLLFIPIFWRJZW5YD6TT2FIKC64HPRVG34MR`
- Freelancer: `GAOPLVTKSLCNGI3E7XTFZLENY2QQ355ZCFNND2FZ5V3TYPPER57PZ242`
- Arbiter: `GD65SDWQJMPQPAXJIZWJ5NE4Z655WNWF3PTEFDOVG6HIKZ5EE7IDLPGT`

### Approval escrow 100 USDC, wallet-co-signed milestone release

- Escrow account: `GD37DIWZ5C5V6CGSUA3EKSWMJZFLFBIZ7TL3BIEERPOXEHTKNG4PFK3Z`
  (shareable proof link: `/?escrow=GD37DIWZ5C5V6CGSUA3EKSWMJZFLFBIZ7TL3BIEERPOXEHTKNG4PFK3Z`)
- Setup: `433809f75956b1b06eac234c178d6d0834de1012842dd14cd230b1f4006c4a2f`
- Proof before release: status `locked`, 100 USDC in escrow ✔
- 60 USDC milestone release, client wallet-signed + freelancer co-sign,
  memo `VaultWork release`:
  `f888a9a19fca6597210f6fabb966955b412cff99fe648c76f53c261c6945993d`
- Proof after release: 40 USDC still locked ✔
- Reputation receipt for that tx: payment 60 USDC escrow → freelancer,
  ledger 6231260, digest
  `142df4346db62a988ff6f9444bd1161144b35ded4980e175df75c6225ae5aada` ✔

### Time-lock escrow 25 XLM, wallet-signed claim

- Balance ID: `000000001daa3e66ecb26c9d4cae6adfe027b74eb217a5e2f60a9df26dcbfbbe7f3e6df8`
- Create: `6eedd5cf8c56b20544d0dd3a478841bbcac8358634069701318cb79b826b3699`
- Proof link data: status `locked`, 25 XLM ✔
- Freelancer claim, wallet-signed XDR submitted via `/api/tx/submit`:
  `b1c96f1fde3c4db56a03710ac613f811b078b9ee84fd591f67f56ba19ddffb92`

### Circle testnet USDC trustline (real issuer)

- Account: `GDNUPK752UABCIQHAP2NQSSPF2QB7LU4OAY2DQUUFZKI7FTX3IBCE2SH`
- Trustline to `USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`
  (Circle's official testnet issuer):
  `5bdb90237864732eaf23b6c392b205e9bdba4fe0b9cb9a257f081df46a8d22f8`
- Funding that trustline needs the Circle faucet (web captcha, no API),
  which is why the one-click demo defaults to `USDC_ISSUER=demo` on
  Render while the code default is Circle. See README.

## v4 — Soroban contract escrow (deployed, funded, milestone released)

Contract: `CBTL7SC7WYESYRRKKB3ZFEVYXBYVEZFUEVYTHOAVZJWGKDEIOWEJ4URV`
https://stellar.expert/explorer/testnet/contract/CBTL7SC7WYESYRRKKB3ZFEVYXBYVEZFUEVYTHOAVZJWGKDEIOWEJ4URV
Source + 7 unit tests: `contracts/escrow/` · Full log:
`contracts/escrow/DEPLOYMENT.md`

- Terms: 30 XLM, 3 × 10 XLM milestones, native XLM SAC
- fund 30 XLM: `127c6c894ed41b2657164427723748d79bc3f095cb4f6e6d3559c11559dbeaa0`
- approve_release milestone 1 (10 XLM → freelancer):
  `8ba36e5059c155ffff43aa9dfa64c558d4a07a49e3479b6f8ab2aeb908525cca`
- Re-release attempt rejected on-chain: `MilestoneAlreadySettled` ✔
- Live state via API: `GET /api/contract` (funded, m1 released, m2–m3 locked)

## Demo video

`vaultwork-demo.mp4` (94s, 1080p) — the flow shown executed for real
on testnet during capture (lock 100 XLM `8c63c052e171…`, solo theft
rejected `tx_bad_auth`, release `4916535a0663…`, receipt generated).
