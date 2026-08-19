import "server-only";

import { SuiGrpcClient } from "@mysten/sui/grpc";
import {
  isValidSuiAddress,
  isValidTransactionDigest,
  normalizeSuiAddress,
} from "@mysten/sui/utils";
import {
  calculateMistAmount,
  formatMistAsSui,
  inspectSuiPayment,
} from "@/lib/sui-payment";

const TESTNET_RPC_URL = "https://fullnode.testnet.sui.io:443";
const ZERO = BigInt(0);
const DEFAULT_MIST_PER_USD = BigInt(1_000_000);

export const SUI_TESTNET = {
  name: "Sui Testnet",
  explorer: "https://suiscan.xyz/testnet/tx/",
  faucet: "https://faucet.sui.io/",
} as const;

type SuiUnlockConfig =
  | {
      enabled: true;
      amountMist: string;
      amountSui: string;
      treasuryAddress: string;
    }
  | {
      enabled: false;
      amountMist: string;
      amountSui: string;
      treasuryAddress: null;
    };

export type SuiPaymentCheck =
  | { ok: true; digest: string; sender: string; amountMist: string }
  | { ok: false; reason: string };

function readMistPerUsd() {
  const configured = process.env.SUI_TESTNET_MIST_PER_USD?.trim();
  if (!configured) return DEFAULT_MIST_PER_USD;
  if (!/^\d+$/.test(configured) || BigInt(configured) <= ZERO) {
    throw new Error("SUI_TESTNET_MIST_PER_USD must be a positive integer");
  }
  return BigInt(configured);
}

export function getSuiUnlockConfig(priceUsd: string): SuiUnlockConfig {
  const mistPerUsd = readMistPerUsd();
  const amountMist = calculateMistAmount(priceUsd, mistPerUsd);
  const configuredTreasury = process.env.SUI_TESTNET_TREASURY_ADDRESS?.trim();
  const validTreasury =
    configuredTreasury && isValidSuiAddress(configuredTreasury)
      ? normalizeSuiAddress(configuredTreasury)
      : null;

  if (!validTreasury || amountMist <= ZERO) {
    return {
      enabled: false,
      amountMist: amountMist.toString(),
      amountSui: formatMistAsSui(amountMist),
      treasuryAddress: null,
    };
  }

  return {
    enabled: true,
    amountMist: amountMist.toString(),
    amountSui: formatMistAsSui(amountMist),
    treasuryAddress: validTreasury,
  };
}

function getSuiTestnetClient() {
  return new SuiGrpcClient({
    network: "testnet",
    baseUrl: process.env.SUI_TESTNET_RPC_URL?.trim() || TESTNET_RPC_URL,
  });
}

export async function verifySuiTestnetPayment({
  digest,
  sender,
  recipient,
  minimumMist,
}: {
  digest: string;
  sender: string;
  recipient: string;
  minimumMist: string;
}): Promise<SuiPaymentCheck> {
  if (!isValidTransactionDigest(digest)) {
    return { ok: false, reason: "invalid transaction digest" };
  }
  if (!isValidSuiAddress(sender)) {
    return { ok: false, reason: "invalid sender address" };
  }
  if (!isValidSuiAddress(recipient)) {
    return { ok: false, reason: "invalid treasury address" };
  }

  const required = BigInt(minimumMist);
  const expectedSender = normalizeSuiAddress(sender);
  const expectedRecipient = normalizeSuiAddress(recipient);

  try {
    const result = await getSuiTestnetClient().core.waitForTransaction({
      digest,
      timeout: 20_000,
      include: {
        effects: true,
        transaction: true,
        balanceChanges: true,
      },
    });

    if (result.FailedTransaction || !result.Transaction.status.success) {
      return { ok: false, reason: "transaction failed on Sui testnet" };
    }

    const transaction = result.Transaction;
    return inspectSuiPayment({
      digest: transaction.digest,
      succeeded: transaction.status.success,
      sender: transaction.transaction?.sender,
      balanceChanges: transaction.balanceChanges ?? [],
      expectedSender,
      expectedRecipient,
      minimumMist: required,
    });
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : "testnet lookup failed",
    };
  }
}
