# Demo video v3 — shot list + VO script (ready to capture)

Status: script/assets prepared; capture pipeline from v2 exists at
`~/workspace/stellar-hacks/demo-video-v2/` (capture2.py, vo2.py,
assemble2.py, Piper lessac-medium VO, burned ASS captions). Do NOT ship
a half video: capture must execute the flow live on testnet like v2.
Upload needs Dan's approval + his laptop browser (daniasoy login).

Target: ~100s, 1920×1080, English VO, captions, testnet stated.

| # | Shot (real UI, live testnet) | VO line |
|---|---|---|
| 1 | Hero + sidebar, ⌘K palette open | "VaultWork is milestone escrow for freelancers, built on Stellar." |
| 2 | Connect Freighter, fund wallet one click | "Your wallet is the client. Fund it with one click on testnet." |
| 3 | Lock with Freighter, atomic tx, proof link | "One atomic transaction creates, locks, and funds the escrow. The freelancer sees proof the money is real." |
| 4 | Solo steal attempt → REJECTED stamp | "Try to take it alone, and the ledger itself rejects you." |
| 5 | Milestone template 50/30/20 select, release 50 | "Milestone templates split the payment exactly, release by approval." |
| 6 | Anchor delivery evidence, hash on-chain | "Delivery evidence is fingerprinted on-chain, so disputes have proof." |
| 7 | Dispute card: arbiter settles, freelancer wins | "If they disagree, the arbiter settles with the winner. Nobody pays themselves." |
| 8 | Streaming counter ticking + agent mode + FX | "Streaming payments vest per second. Agents can hire humans over the API, with live FX." |
| 9 | Dashboard list + end card (demo URL, GitHub) | "VaultWork. Escrow that protects freelancers, on Stellar testnet." |

Capture notes: reuse v2 pipeline; add wallet-lock scene with a local
keypair simulating Freighter signing (label honestly in DEMO.md);
verify frames at palette, rejection, evidence, dispute, streaming,
end card before render.
