import "server-only";

import { SuiGrpcClient } from "@mysten/sui/grpc";
import {
  isValidSuiAddress,
  isValidTransactionDigest,
  normalizeSuiAddress,
  SUI_TYPE_ARG,
} from "@mysten/sui/utils";

const TESTNET_RPC_URL = "https://fullnode.testnet.sui.io:443";
const ZERO = BigInt(0);
const DEFAULT_MIST_PER_USD = BigInt(1_000_000);
const PRICE_SCALE = BigInt(100_000_000);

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

function priceToScaledUnits(priceUsd: string) {
  const match = /^(\d+)(?:\.(\d{1,8}))?$/.exec(priceUsd.trim());
  if (!match) throw new Error("Post price is not a valid decimal amount");
  const fraction = (match[2] ?? "").padEnd(8, "0");
  return BigInt(match[1]) * PRICE_SCALE + BigInt(fraction || "0");
}

function mistToSui(amountMist: bigint) {
  const mistPerSui = BigInt(1_000_000_000);
  const whole = amountMist / mistPerSui;
  const fraction = (amountMist % mistPerSui)
    .toString()
    .padStart(9, "0")
    .replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

export function getSuiUnlockConfig(priceUsd: string): SuiUnlockConfig {
  const scaledPrice = priceToScaledUnits(priceUsd);
  const mistPerUsd = readMistPerUsd();
  const amountMist =
    scaledPrice === ZERO
      ? ZERO
      : (scaledPrice * mistPerUsd + PRICE_SCALE - BigInt(1)) / PRICE_SCALE;
  const configuredTreasury = process.env.SUI_TESTNET_TREASURY_ADDRESS?.trim();
  const validTreasury =
    configuredTreasury && isValidSuiAddress(configuredTreasury)
      ? normalizeSuiAddress(configuredTreasury)
      : null;

  if (!validTreasury || amountMist <= ZERO) {
    return {
      enabled: false,
      amountMist: amountMist.toString(),
      amountSui: mistToSui(amountMist),
      treasuryAddress: null,
    };
  }

  return {
    enabled: true,
    amountMist: amountMist.toString(),
    amountSui: mistToSui(amountMist),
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
    const actualSender = transaction.transaction?.sender;
    if (!actualSender || normalizeSuiAddress(actualSender) !== expectedSender) {
      return { ok: false, reason: "payment sender mismatch" };
    }

    const received = (transaction.balanceChanges ?? [])
      .filter(
        (change) =>
          change.coinType === SUI_TYPE_ARG &&
          normalizeSuiAddress(change.address) === expectedRecipient &&
          BigInt(change.amount) > ZERO,
      )
      .reduce((sum, change) => sum + BigInt(change.amount), ZERO);

    if (received < required) {
      return { ok: false, reason: "treasury received less SUI than required" };
    }

    return {
      ok: true,
      digest: transaction.digest,
      sender: expectedSender,
      amountMist: received.toString(),
    };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : "testnet lookup failed",
    };
  }
}
