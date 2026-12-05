"use client";

import { BadgeCheck, Check, Link2, Loader2, Share2 } from "lucide-react";
import { useState } from "react";
import { useOptionalWallet } from "@/components/wallet/WalletProvider";
import { buttonClasses } from "@/components/ui/Button";

type State = { kind: "idle" } | { kind: "working" } | { kind: "done"; url: string; copied: boolean } | { kind: "error"; message: string };

/**
 * "Share my report": only the wallet's owner can share, proven with a free
 * Sign-In With Solana message signature. Viewers of other wallets see why.
 */
export function ShareButton({ wallet, fromSec, toSec }: { wallet: string; fromSec: number; toSec: number; days: 7 | 30 }) {
  const ctx = useOptionalWallet();
  const [state, setState] = useState<State>({ kind: "idle" });
  const isOwnerConnected = ctx?.address === wallet;
  const verified = isOwnerConnected && ctx?.session.address === wallet;

  async function share() {
    if (!ctx) return;
    if (!verified) {
      const ok = await ctx.session.signIn();
      if (!ok) return;
    }
    setState({ kind: "working" });
    try {
      const res = await fetch("/api/share", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet, fromSec, toSec }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Couldn’t create the share card");
      const url = new URL(body.url, window.location.origin).toString();
      let copied = false;
      try {
        await navigator.clipboard.writeText(url);
        copied = true;
      } catch {
        /* clipboard may be blocked; the link is shown instead */
      }
      setState({ kind: "done", url, copied });
    } catch (e) {
      setState({ kind: "error", message: (e as Error).message });
    }
  }

  if (!isOwnerConnected) {
    return (
      <p className="hidden items-center gap-2 text-xs text-faint sm:flex">
        <Share2 aria-hidden className="size-3.5" />
        Connect this wallet and sign in (free) to share its report.
      </p>
    );
  }

  if (state.kind === "done") {
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1 text-emerald-400">
          <Check aria-hidden className="size-3.5" /> {state.copied ? "Link copied" : "Share card ready"}
        </span>
        <a href={state.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted underline-offset-2 hover:text-fg hover:underline">
          <Link2 aria-hidden className="size-3.5" /> Open share card
        </a>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-start gap-1.5">
      <button type="button" onClick={share} disabled={state.kind === "working"} className={buttonClasses("secondary", "sm")}>
        {state.kind === "working" ? <Loader2 aria-hidden className="size-4 animate-spin" /> : verified ? <BadgeCheck aria-hidden className="size-4 text-emerald-400" /> : <Share2 aria-hidden className="size-4" />}
        {state.kind === "working" ? "Recomputing on the server…" : verified ? "Share my report" : "Sign in & share"}
      </button>
      {state.kind === "error" && <p className="text-xs text-rose-400">{state.message}</p>}
    </div>
  );
}
