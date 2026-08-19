export const SUI_RECEIPT_EVENT = "veil:sui-receipt";
export const SUI_LAST_RECEIPT_KEY = "veil:sui-last-receipt";

const pendingKey = (storageKey: string) => `veil:sui-pending:${storageKey}`;

export type SuiPendingPayment = {
  postId: string;
  regionId?: string;
  digest: string;
  walletAddress: string;
  settlementStartedAt: number;
};

export type SuiPaymentReceipt = SuiPendingPayment & {
  explorerUrl: string;
  verifiedAt: number;
};

function readStored<T>(key: string): T | null {
  try {
    const value = window.localStorage.getItem(key);
    return value ? (JSON.parse(value) as T) : null;
  } catch {
    return null;
  }
}

export function readPendingSuiPayment(storageKey: string) {
  return readStored<SuiPendingPayment>(pendingKey(storageKey));
}

export function savePendingSuiPayment(
  storageKey: string,
  payment: SuiPendingPayment,
) {
  window.localStorage.setItem(pendingKey(storageKey), JSON.stringify(payment));
}

export function clearPendingSuiPayment(storageKey: string) {
  window.localStorage.removeItem(pendingKey(storageKey));
}

export function readLastSuiReceipt() {
  return readStored<SuiPaymentReceipt>(SUI_LAST_RECEIPT_KEY);
}

export function saveLastSuiReceipt(receipt: SuiPaymentReceipt) {
  window.localStorage.setItem(SUI_LAST_RECEIPT_KEY, JSON.stringify(receipt));
  window.dispatchEvent(new CustomEvent(SUI_RECEIPT_EVENT, { detail: receipt }));
}
