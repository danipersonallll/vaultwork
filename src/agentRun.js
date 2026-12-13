// Last recorded autonomous agent-hire run (scripts/agent-hire.mjs),
// executed for real against the live demo API on Stellar testnet.
// Updated by hand after each recorded run — tx hashes are verifiable
// on any testnet explorer. Run it yourself:
//   VAULTWORK_API=https://vaultwork-delta.vercel.app node scripts/agent-hire.mjs

export const LAST_AGENT_RUN = {
  recorded: true,
  date: "2026-12-14",
  api: "https://vaultwork-delta.vercel.app",
  escrowAccount: "GBUP7OLH3JASZKDCUBSX76O5I3VIM4V6FVNVQSRTK5QQS6ZS4C7KF7YL",
  setupTx: "09eda40e84531b0d1723b5cb5e13160baed576935947a51cc1401b5ae25b004d",
  releaseTx: "6343b27bcb45d03da71baccaab66e970a7ac21e46eec423b665fe068b7acf207",
  amount: "100",
  asset: "USDC (test)",
  receiptDigest: "d7c514992c811312a8ec18928974799971576269d66b624443ff7fb6df1a92c1",
  note: "Agent created accounts, locked 100 test USDC in 2-of-3 escrow, verified proof-of-funds (status locked), checked the deliverable hash, released the milestone and fetched the reputation receipt — no human clicks. Delivery check is simulated (hash match); swap in real verification.",
};
