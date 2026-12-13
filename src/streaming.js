// Streaming milestone mode: read live state of the deployed VaultWork
// streaming escrow contract (contracts/streaming) via Soroban RPC
// simulation. Read-only — no keys, no signing. Testnet only.
//
// The contract vests linearly per second between start_time and
// end_time; the freelancer withdraws vested funds anytime, the client
// can cancel and reclaim only the unvested remainder.

import { Contract, Networks, rpc, scValToNative, TransactionBuilder, Account } from "@stellar/stellar-sdk";
import { isContractId } from "./soroban.js";

// Set after testnet deployment (see contracts/streaming/DEPLOYMENT.md).
export const STREAMING_CONTRACT_ID =
  process.env.STREAMING_CONTRACT_ID ?? "CDCSEL6NNADCEO4DU3LUC4NIGMEBK3EZK4E24SYRADNJEQFWN27Z4ZDW";

const RPC_URL = process.env.SOROBAN_RPC_URL ?? "https://soroban-testnet.stellar.org";
const SIM_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

/** Stroops (i128 smallest unit) -> decimal string with 7 places trimmed. */
export function stroopsToDecimal(stroops) {
  const v = BigInt(stroops);
  const sign = v < 0n ? "-" : "";
  const abs = v < 0n ? -v : v;
  const whole = abs / 10_000_000n;
  const frac = (abs % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return sign + whole.toString() + (frac ? `.${frac}` : "");
}

/**
 * Pure vesting math, mirroring the contract exactly (integer floor).
 * Amounts are stroops (BigInt or string); times are unix seconds.
 * Returns vested stroops as BigInt.
 */
export function computeVested({ total, startTime, endTime, now, cancelled = false, frozenVested = 0n }) {
  if (cancelled) return BigInt(frozenVested);
  const totalB = BigInt(total);
  if (now <= startTime) return 0n;
  if (now >= endTime) return totalB;
  return (totalB * BigInt(now - startTime)) / BigInt(endTime - startTime);
}

export async function getStreamState(contractId = STREAMING_CONTRACT_ID) {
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
    throw new Error("Stream state unavailable (simulation failed — wrong contract or not initialized)");
  }
  const s = scValToNative(sim.result.retval);
  if (!s || s.total_amount === undefined || s.start_time === undefined
      || s.end_time === undefined || s.vested_amount === undefined) {
    throw new Error("Not a VaultWork streaming contract");
  }
  const total = BigInt(s.total_amount);
  const duration = Number(s.end_time) - Number(s.start_time);
  const ratePerSecond = duration > 0 ? Number(total) / 1e7 / duration : 0;
  return {
    contractId,
    network: "testnet",
    client: s.client,
    freelancer: s.freelancer,
    token: s.token,
    totalStroops: total.toString(),
    total: stroopsToDecimal(total),
    startTime: Number(s.start_time),
    endTime: Number(s.end_time),
    funded: Boolean(s.funded),
    cancelled: Boolean(s.cancelled),
    frozenVestedStroops: BigInt(s.frozen_vested).toString(),
    withdrawnStroops: BigInt(s.withdrawn_amount).toString(),
    withdrawn: stroopsToDecimal(s.withdrawn_amount),
    refundedStroops: BigInt(s.refunded_amount).toString(),
    refunded: stroopsToDecimal(s.refunded_amount),
    ledgerNow: Number(s.now),
    vestedStroops: BigInt(s.vested_amount).toString(),
    vested: stroopsToDecimal(s.vested_amount),
    withdrawableStroops: BigInt(s.withdrawable_amount).toString(),
    withdrawable: stroopsToDecimal(s.withdrawable_amount),
    unvestedStroops: BigInt(s.unvested_amount).toString(),
    unvested: stroopsToDecimal(s.unvested_amount),
    ratePerSecond,
    explorer: `https://stellar.expert/explorer/testnet/contract/${contractId}`,
  };
}
