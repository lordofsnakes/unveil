import assert from "node:assert/strict";
import test from "node:test";
import { SUI_TYPE_ARG } from "@mysten/sui/utils";
import {
  calculateMistAmount,
  formatMistAsSui,
  inspectSuiPayment,
} from "../lib/sui-payment";

const sender = "0x1";
const treasury = "0x2";

test("calculates and rounds the configured testnet amount", () => {
  assert.equal(calculateMistAmount("2.50", BigInt(1_000_000)), BigInt(2_500_000));
  assert.equal(calculateMistAmount("0.00000001", BigInt(1)), BigInt(1));
  assert.equal(formatMistAsSui(BigInt(2_500_000)), "0.0025");
});

test("rejects a transaction sent by another wallet", () => {
  const result = inspectSuiPayment({
    digest: "example-digest",
    succeeded: true,
    sender: "0x3",
    balanceChanges: [],
    expectedSender: sender,
    expectedRecipient: treasury,
    minimumMist: BigInt(1),
  });
  assert.deepEqual(result, { ok: false, reason: "payment sender mismatch" });
});

test("rejects an underpayment even when unrelated balances increase", () => {
  const result = inspectSuiPayment({
    digest: "example-digest",
    succeeded: true,
    sender,
    balanceChanges: [
      { address: treasury, coinType: SUI_TYPE_ARG, amount: "99" },
      { address: "0x4", coinType: SUI_TYPE_ARG, amount: "1000" },
    ],
    expectedSender: sender,
    expectedRecipient: treasury,
    minimumMist: BigInt(100),
  });
  assert.deepEqual(result, {
    ok: false,
    reason: "treasury received less SUI than required",
  });
});

test("accepts summed native-token credits to the treasury", () => {
  const result = inspectSuiPayment({
    digest: "example-digest",
    succeeded: true,
    sender,
    balanceChanges: [
      { address: treasury, coinType: SUI_TYPE_ARG, amount: "60" },
      { address: treasury, coinType: SUI_TYPE_ARG, amount: "40" },
      { address: treasury, coinType: "0x2::coin::OTHER", amount: "500" },
    ],
    expectedSender: sender,
    expectedRecipient: treasury,
    minimumMist: BigInt(100),
  });
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.amountMist, "100");
});

test("rejects a failed transaction", () => {
  const result = inspectSuiPayment({
    digest: "example-digest",
    succeeded: false,
    sender,
    balanceChanges: [],
    expectedSender: sender,
    expectedRecipient: treasury,
    minimumMist: BigInt(1),
  });
  assert.deepEqual(result, {
    ok: false,
    reason: "transaction failed on Sui testnet",
  });
});
