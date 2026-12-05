"use client";

import { useEffect, useState } from "react";
import type { LegAnalysis } from "@/lib/core/types";
import { CandleChart, type Candle } from "@/components/report/CandleChart";
import { Skeleton } from "@/components/ui/Skeleton";

type State = { kind: "loading" } | { kind: "ok"; candles: Candle[] } | { kind: "error"; message: string };

/**
 * Loads 15 s candles of the independent cross-check pool around the fill
 * (CoinGecko pool OHLCV, via our server route) and plots the user's fill price
 * against the price implied by the pre-trade reference.
 */
export function EvidenceCandles({ leg, fillTs }: { leg: LegAnalysis; fillTs: number }) {
  const cc = leg.crossCheck;
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    if (!cc) return;
    const ctrl = new AbortController();
    fetch(`/api/evidence/candles?pool=${cc.pool}&token=${cc.token}&ts=${fillTs}`, { signal: ctrl.signal })
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error ?? "Couldn’t load candles");
        setState({ kind: "ok", candles: body.candles as Candle[] });
      })
      .catch((e: Error) => {
        if (!ctrl.signal.aborted) setState({ kind: "error", message: e.message });
      });
    return () => ctrl.abort();
  }, [cc, fillTs]);

  if (!cc) return null;
  if (state.kind === "loading") return <Skeleton className="h-40 w-full" />;
  if (state.kind === "error") return <p className="text-xs text-faint">Candles unavailable: {state.message}</p>;
  if (!state.candles.length) return <p className="text-xs text-faint">No candles in this window (the pool didn’t trade).</p>;
  return (
    <CandleChart
      candles={state.candles}
      fillTs={fillTs}
      referenceUsd={cc.impliedUsd}
      fillUsd={cc.realisedUsd ?? undefined}
      title="Independent pool · 15 s candles around the fill"
    />
  );
}
