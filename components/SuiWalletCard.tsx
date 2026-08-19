"use client";

import { useEffect, useState } from "react";
import { useCurrentAccount } from "@mysten/dapp-kit-react";
import { ConnectButton } from "@mysten/dapp-kit-react/ui";
import { ExternalLink, Waves } from "lucide-react";
import { suiDAppKit, suiTestnetClient } from "@/lib/sui-client";
import {
  readLastSuiReceipt,
  SUI_RECEIPT_EVENT,
  type SuiPaymentReceipt,
} from "@/lib/sui-receipts";

function compactAddress(address: string) {
  return `${address.slice(0, 8)}…${address.slice(-6)}`;
}

function formatSui(balance: string | null) {
  if (!balance) return "0";
  const amount = Number(balance) / 1_000_000_000;
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 }).format(amount);
}

export default function SuiWalletCard() {
  const account = useCurrentAccount({ dAppKit: suiDAppKit });
  const [balance, setBalance] = useState<string | null>(null);
  const [lastReceipt, setLastReceipt] = useState<SuiPaymentReceipt | null>(null);

  useEffect(() => {
    setLastReceipt(readLastSuiReceipt());
    const updateReceipt = (event: Event) => {
      setLastReceipt((event as CustomEvent<SuiPaymentReceipt>).detail);
    };
    window.addEventListener(SUI_RECEIPT_EVENT, updateReceipt);
    return () => window.removeEventListener(SUI_RECEIPT_EVENT, updateReceipt);
  }, []);

  useEffect(() => {
    if (!account) {
      setBalance(null);
      return;
    }

    let active = true;
    void suiTestnetClient.core
      .getBalance({ owner: account.address })
      .then(({ balance: result }) => {
        if (active) setBalance(result.balance);
      })
      .catch((error: unknown) => {
        console.error("[sui-wallet] balance failed:", error);
        if (active) setBalance(null);
      });
    return () => {
      active = false;
    };
  }, [account]);

  return (
    <section className="border-hairline border-y px-[18px] py-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Waves size={18} className="text-cyan-400" />
            <h2 className="text-faint text-[13px] font-bold tracking-[0.04em]">
              SUI TESTNET
            </h2>
          </div>
          <p className="text-muted mt-2 text-[14px] leading-snug">
            Connect a testnet wallet to unlock posts with an on-chain payment.
          </p>
        </div>
        <span className="rounded-pill border border-cyan-400/30 bg-cyan-400/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.1em] text-cyan-400">
          Live
        </span>
      </div>

      <div className="bg-surface-2 border-hairline mt-5 rounded-md border p-4">
        {account ? (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="font-mono text-[13px] font-semibold">
                {compactAddress(account.address)}
              </div>
              <div className="text-faint mt-1 text-[12px]">
                {formatSui(balance)} SUI · testnet
              </div>
            </div>
            <ConnectButton instance={suiDAppKit} />
          </div>
        ) : (
          <ConnectButton instance={suiDAppKit}>Connect Sui wallet</ConnectButton>
        )}
      </div>

      <a
        href="https://faucet.sui.io/"
        target="_blank"
        rel="noreferrer"
        className="text-muted hover:text-text mt-3 inline-flex items-center gap-1.5 text-[12px] font-semibold"
      >
        Get testnet SUI
        <ExternalLink size={13} />
      </a>

      {lastReceipt && (
        <a
          href={lastReceipt.explorerUrl}
          target="_blank"
          rel="noreferrer"
          className="text-muted hover:text-text ml-4 mt-3 inline-flex items-center gap-1.5 text-[12px] font-semibold"
        >
          Last payment receipt
          <ExternalLink size={13} />
        </a>
      )}
    </section>
  );
}
