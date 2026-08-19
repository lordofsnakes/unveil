import { normalizeSuiAddress, SUI_TYPE_ARG } from "@mysten/sui/utils";

const ZERO = BigInt(0);
const PRICE_SCALE = BigInt(100_000_000);

export type PaymentBalanceChange = {
  address: string;
  coinType: string;
  amount: string;
};

export type PaymentInspection =
  | { ok: true; digest: string; sender: string; amountMist: string }
  | { ok: false; reason: string };

export function calculateMistAmount(priceUsd: string, mistPerUsd: bigint) {
  const match = /^(\d+)(?:\.(\d{1,8}))?$/.exec(priceUsd.trim());
  if (!match) throw new Error("Post price is not a valid decimal amount");
  if (mistPerUsd <= ZERO) throw new Error("MIST per USD must be positive");

  const fraction = (match[2] ?? "").padEnd(8, "0");
  const scaledPrice =
    BigInt(match[1]) * PRICE_SCALE + BigInt(fraction || "0");
  return scaledPrice === ZERO
    ? ZERO
    : (scaledPrice * mistPerUsd + PRICE_SCALE - BigInt(1)) / PRICE_SCALE;
}

export function formatMistAsSui(amountMist: bigint) {
  const mistPerSui = BigInt(1_000_000_000);
  const whole = amountMist / mistPerSui;
  const fraction = (amountMist % mistPerSui)
    .toString()
    .padStart(9, "0")
    .replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

export function inspectSuiPayment({
  digest,
  succeeded,
  sender,
  balanceChanges,
  expectedSender,
  expectedRecipient,
  minimumMist,
}: {
  digest: string;
  succeeded: boolean;
  sender?: string | null;
  balanceChanges: PaymentBalanceChange[];
  expectedSender: string;
  expectedRecipient: string;
  minimumMist: bigint;
}): PaymentInspection {
  if (!succeeded) {
    return { ok: false, reason: "transaction failed on Sui testnet" };
  }

  const normalizedSender = normalizeSuiAddress(expectedSender);
  if (!sender || normalizeSuiAddress(sender) !== normalizedSender) {
    return { ok: false, reason: "payment sender mismatch" };
  }

  const normalizedRecipient = normalizeSuiAddress(expectedRecipient);
  const received = balanceChanges
    .filter(
      (change) =>
        change.coinType === SUI_TYPE_ARG &&
        normalizeSuiAddress(change.address) === normalizedRecipient &&
        BigInt(change.amount) > ZERO,
    )
    .reduce((sum, change) => sum + BigInt(change.amount), ZERO);

  if (received < minimumMist) {
    return { ok: false, reason: "treasury received less SUI than required" };
  }

  return {
    ok: true,
    digest,
    sender: normalizedSender,
    amountMist: received.toString(),
  };
}
