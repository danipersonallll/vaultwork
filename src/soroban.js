// Soroban contract mode: read live state of the deployed VaultWork
// escrow contract (contracts/escrow) via Soroban RPC simulation.
// Read-only — no keys, no signing. Testnet only.

import { Contract, Networks, rpc, scValToNative, StrKey, TransactionBuilder, Account } from "@stellar/stellar-sdk";

export const ESCROW_CONTRACT_ID =
  process.env.ESCROW_CONTRACT_ID ??
  "CDRMF2K2RLZ4C2OFXC55UPQHLSMVQY2SOC4ZAW43LETKIOL26NQPXBN7";

const RPC_URL = process.env.SOROBAN_RPC_URL ?? "https://soroban-testnet.stellar.org";

// Any funded-or-not G... works as simulation source; sequence is ignored
// for read-only simulation. Use the native XLM SAC admin-less dummy:
const SIM_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

export function isContractId(id) {
  return typeof id === "string" && StrKey.isValidContract(id);
}

export async function getContractState(contractId = ESCROW_CONTRACT_ID) {
  if (!isContractId(contractId)) throw new Error("invalid contract id");
  const server = new rpc.Server(RPC_URL);
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(new Account(SIM_SOURCE, "0"), {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call("get_state"))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error("Contract state unavailable (simulation failed — wrong contract or not initialized)");
  }
  const state = scValToNative(sim.result.retval);
  if (!state || !Array.isArray(state.milestones) || state.total_amount === undefined
      || !state.client || !state.freelancer || !state.arbiter) {
    throw new Error("Not a VaultWork escrow contract");
  }
  const milestones = (state.milestones ?? []).map((m) => ({
    amount: m.amount?.toString(),
    settled: Boolean(m.released || m.refunded),
    refunded: Boolean(m.refunded),
    released: Boolean(m.released),
  }));
  return {
    contractId,
    network: "testnet",
    client: state.client,
    freelancer: state.freelancer,
    arbiter: state.arbiter,
    token: state.token,
    totalAmount: state.total_amount?.toString(),
    funded: Boolean(state.funded),
    milestones,
    explorer: `https://stellar.expert/explorer/testnet/contract/${contractId}`,
  };
}
