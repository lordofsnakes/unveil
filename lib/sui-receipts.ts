export const SUI_RECEIPT_EVENT = "veil:sui-receipt";
export const SUI_LAST_RECEIPT_KEY = "veil:sui-last-receipt";

const pendingKey = (postId: string) => `veil:sui-pending:${postId}`;

export type SuiPendingPayment = {
  postId: string;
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

export function readPendingSuiPayment(postId: string) {
  return readStored<SuiPendingPayment>(pendingKey(postId));
}

export function savePendingSuiPayment(payment: SuiPendingPayment) {
  window.localStorage.setItem(pendingKey(payment.postId), JSON.stringify(payment));
}

export function clearPendingSuiPayment(postId: string) {
  window.localStorage.removeItem(pendingKey(postId));
}

export function readLastSuiReceipt() {
  return readStored<SuiPaymentReceipt>(SUI_LAST_RECEIPT_KEY);
}

export function saveLastSuiReceipt(receipt: SuiPaymentReceipt) {
  window.localStorage.setItem(SUI_LAST_RECEIPT_KEY, JSON.stringify(receipt));
  window.dispatchEvent(new CustomEvent(SUI_RECEIPT_EVENT, { detail: receipt }));
}
