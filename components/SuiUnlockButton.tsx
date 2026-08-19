"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useCurrentAccount } from "@mysten/dapp-kit-react";
import { ConnectButton } from "@mysten/dapp-kit-react/ui";
import { Transaction } from "@mysten/sui/transactions";
import { ExternalLink, RotateCcw, Waves } from "lucide-react";
import { suiDAppKit } from "@/lib/sui-client";
import {
  clearPendingSuiPayment,
  readPendingSuiPayment,
  saveLastSuiReceipt,
  savePendingSuiPayment,
  type SuiPendingPayment,
} from "@/lib/sui-receipts";
import { useAppAuth } from "./useAppAuth";

type CheckoutConfig = {
  enabled: boolean;
  network: "testnet";
  amountMist: string;
  amountSui: string;
  treasuryAddress: string | null;
  faucetUrl: string;
};

export default function SuiUnlockButton({
  postId,
  regionId,
  compact = false,
  onUnlock,
}: {
  postId: string;
  regionId?: string;
  compact?: boolean;
  onUnlock: (signedUrl: string, settlementMs: number) => void;
}) {
  const router = useRouter();
  const { isLoaded, isSignedIn } = useAppAuth();
  const account = useCurrentAccount({ dAppKit: suiDAppKit });
  const [config, setConfig] = useState<CheckoutConfig | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedPayment, setSubmittedPayment] =
    useState<SuiPendingPayment | null>(null);
  const endpoint = regionId ? "/api/sui/unlock/region" : "/api/sui/unlock";
  const storageKey = regionId ? `${postId}:${regionId}` : postId;

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ postId });
    if (regionId) params.set("regionId", regionId);
    void fetch(`${endpoint}?${params.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as CheckoutConfig;
      })
      .then((nextConfig) => setConfig(nextConfig))
      .catch((fetchError: unknown) => {
        if (!(fetchError instanceof DOMException && fetchError.name === "AbortError")) {
          console.error("[sui-unlock] config failed:", fetchError);
        }
      });
    return () => controller.abort();
  }, [endpoint, postId, regionId]);

  useEffect(() => {
    setSubmittedPayment(readPendingSuiPayment(storageKey));
  }, [storageKey]);

  const checkoutConfig = config?.enabled && config.treasuryAddress ? config : null;
  if (!checkoutConfig && !submittedPayment) return null;

  async function verifyPayment(payment: SuiPendingPayment) {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        postId: payment.postId,
        regionId: payment.regionId,
        paymentTxDigest: payment.digest,
        walletAddress: payment.walletAddress,
        settlementStartedAt: payment.settlementStartedAt,
      }),
    });
    const body = (await response.json().catch(() => ({}))) as {
      error?: string;
      signedUrl?: string;
      settlementMs?: number;
      explorerUrl?: string;
    };
    if (!response.ok || !body.signedUrl) {
      throw new Error(body.error ?? "Testnet unlock verification failed");
    }

    const explorerUrl =
      body.explorerUrl ?? `https://suiscan.xyz/testnet/tx/${payment.digest}`;
    clearPendingSuiPayment(storageKey);
    setSubmittedPayment(null);
    saveLastSuiReceipt({ ...payment, explorerUrl, verifiedAt: Date.now() });
    onUnlock(body.signedUrl, body.settlementMs ?? 0);
  }

  async function retryVerification() {
    if (!submittedPayment || pending) return;
    if (!isSignedIn) {
      router.push("/sign-in");
      return;
    }
    setPending(true);
    setError(null);
    try {
      await verifyPayment(submittedPayment);
    } catch (verificationError) {
      console.error("[sui-unlock] verification retry failed:", verificationError);
      setError(
        verificationError instanceof Error
          ? verificationError.message
          : "Testnet unlock verification failed",
      );
    } finally {
      setPending(false);
    }
  }

  async function payWithSui() {
    if (!isLoaded || pending) return;
    if (!isSignedIn) {
      router.push("/sign-in");
      return;
    }
    if (!account || !config?.enabled || !config.treasuryAddress) return;

    setPending(true);
    setError(null);
    const settlementStartedAt = Date.now();

    try {
      const transaction = new Transaction();
      transaction.transferObjects(
        [transaction.coin({ balance: BigInt(config.amountMist) })],
        config.treasuryAddress,
      );

      const result = await suiDAppKit.signAndExecuteTransaction({
        transaction,
        network: "testnet",
      });
      if (result.FailedTransaction) {
        throw new Error(
          result.FailedTransaction.status.error?.message ??
            "The testnet transaction failed",
        );
      }

      const payment: SuiPendingPayment = {
        postId,
        regionId,
        digest: result.Transaction.digest,
        walletAddress: account.address,
        settlementStartedAt,
      };
      savePendingSuiPayment(storageKey, payment);
      setSubmittedPayment(payment);
      await verifyPayment(payment);
    } catch (paymentError) {
      console.error("[sui-unlock] failed:", paymentError);
      setError(
        paymentError instanceof Error
          ? paymentError.message
          : "Sui testnet unlock failed",
      );
    } finally {
      setPending(false);
    }
  }

  if (compact) {
    if (!account && !submittedPayment) {
      return <ConnectButton instance={suiDAppKit}>SUI</ConnectButton>;
    }
    return (
      <button
        type="button"
        onClick={submittedPayment ? retryVerification : payWithSui}
        disabled={pending || (!submittedPayment && !checkoutConfig)}
        title={error ?? "Pay with SUI on testnet"}
        aria-label={submittedPayment ? "Retry testnet verification" : "Pay with SUI on testnet"}
        className="flex items-center gap-1 rounded-pill border border-cyan-300/50 bg-cyan-950/80 px-2.5 py-1.5 text-[12px] font-semibold text-cyan-50 disabled:opacity-60"
      >
        {pending ? (
          <span
            aria-hidden
            className="size-[13px] rounded-full border-2 border-cyan-100/35 border-t-cyan-50"
            style={{ animation: "vspin 0.7s linear infinite" }}
          />
        ) : submittedPayment ? (
          <RotateCcw size={12} />
        ) : (
          <Waves size={12} />
        )}
        SUI
      </button>
    );
  }

  return (
    <div className="flex w-full flex-col items-center gap-2">
      <div className="flex w-full items-center gap-2 px-8" aria-hidden>
        <span className="h-px flex-1 bg-white/20" />
        <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-white/60">
          or testnet
        </span>
        <span className="h-px flex-1 bg-white/20" />
      </div>

      {checkoutConfig && account ? (
        <button
          type="button"
          onClick={payWithSui}
          disabled={pending}
          className="flex h-10 min-w-[188px] items-center justify-center gap-2 rounded-pill border border-cyan-300/45 bg-cyan-950/65 px-5 text-[13px] font-semibold text-cyan-50 backdrop-blur transition-transform active:scale-[0.96] disabled:opacity-60"
        >
          {pending ? (
            <span
              aria-hidden
              className="size-[15px] rounded-full border-2 border-cyan-100/35 border-t-cyan-50"
              style={{ animation: "vspin 0.7s linear infinite" }}
            />
          ) : (
            <Waves size={16} />
          )}
          {pending ? "Verifying on testnet…" : `${checkoutConfig.amountSui} SUI`}
        </button>
      ) : checkoutConfig ? (
        <ConnectButton instance={suiDAppKit}>Connect Sui wallet</ConnectButton>
      ) : null}

      {error && <p className="text-danger max-w-[260px] text-center text-xs">{error}</p>}

      {submittedPayment && (
        <div className="flex items-center gap-3 text-xs">
          <button
            type="button"
            onClick={retryVerification}
            disabled={pending}
            className="inline-flex items-center gap-1.5 font-semibold text-cyan-200 disabled:opacity-60"
          >
            <RotateCcw size={13} />
            Retry verification
          </button>
          <a
            href={`https://suiscan.xyz/testnet/tx/${submittedPayment.digest}`}
            target="_blank"
            rel="noreferrer"
            className="text-muted hover:text-text inline-flex items-center gap-1"
          >
            View receipt <ExternalLink size={12} />
          </a>
        </div>
      )}
    </div>
  );
}
