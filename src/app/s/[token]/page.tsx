import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BadgeCheck } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { CoinGeckoAttribution } from "@/components/brand/CoinGeckoAttribution";
import { readShareCard } from "@/lib/server/share";
import { shortAddr } from "@/lib/core/address";

export const metadata: Metadata = { title: "Shared report" };

const usd = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

async function Card({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const c = readShareCard(token);
  if (!c) {
    return (
      <div className="panel p-8 text-center">
        <h1 className="text-lg font-semibold">This share link is invalid or has expired</h1>
        <p className="mt-2 text-sm text-muted">Share links are signed by the server and last 90 days.</p>
        <Link href="/" className="mt-6 inline-block text-sm text-accent hover:underline">Analyse a wallet</Link>
      </div>
    );
  }
  const rows: [string, number][] = [
    ["Price impact & in-swap fees", c.impactUsd],
    ["Sandwich extraction (lower bound)", c.sandwichUsd],
    ["Priority + base fees", c.feesUsd],
    ["Tips", c.tipsUsd],
    ...(c.terminalUsd !== undefined ? ([["Terminal & protocol fees", c.terminalUsd]] as [string, number][]) : []),
  ];
  return (
    <div className="panel p-6 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
        <span className="num">{shortAddr(c.wallet, 6)}</span>
        {c.verifiedOwner ? (
          <span className="inline-flex items-center gap-1.5 text-emerald-400">
            <BadgeCheck aria-hidden className="size-4" /> Owner verified with Sign-In With Solana
          </span>
        ) : (
          <span className="text-faint">Sample card · not created by the wallet&apos;s owner</span>
        )}
      </div>
      <p className="mt-8 text-sm text-muted">
        Hidden cost of {c.swapsAnalysed} swaps · last {c.days} days · {c.swapsIncluded} with reliable prices
      </p>
      <p className="num mt-1 text-5xl font-semibold tracking-tight">{usd(c.totalUsd)}</p>
      <p className="mt-2 text-sm text-muted">
        ± {usd(c.bandUsd)} reference uncertainty{c.costBpsOfVolume !== null && <> · price impact + sandwiches were {(c.costBpsOfVolume / 100).toFixed(2)}% of {usd(c.volumeUsd)} priced volume</>}
      </p>
      <dl className="mt-8 grid gap-3 sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k} className="rounded-lg border border-line px-4 py-3">
            <dt className="text-xs text-faint">{k}</dt>
            <dd className="num mt-1 text-lg">{usd(v)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-6 text-xs text-faint">
        Computed by the Fill Report server on {new Date(c.createdAt).toUTCString()}. Open the live report to see every fill and the evidence behind it.
      </p>
      <Link href={`/report/${c.wallet}?days=${c.days === 30 ? 30 : 7}`} className="mt-4 inline-block text-sm text-accent hover:underline">
        Open the live report →
      </Link>
    </div>
  );
}

export default function SharePage(props: { params: Promise<{ token: string }> }) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-5 py-8">
      <Logo />
      <Suspense fallback={<div className="panel h-80 animate-pulse" />}>
        <Card {...props} />
      </Suspense>
      <CoinGeckoAttribution />
    </div>
  );
}
