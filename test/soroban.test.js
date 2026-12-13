import { test } from "node:test";
import assert from "node:assert/strict";
import { ESCROW_CONTRACT_ID, isContractId } from "../src/soroban.js";

test("deployed contract id is a valid Soroban contract address", () => {
  assert.equal(isContractId(ESCROW_CONTRACT_ID), true);
  assert.equal(isContractId("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF"), false);
  assert.equal(isContractId("nope"), false);
  assert.equal(isContractId(undefined), false);
});
