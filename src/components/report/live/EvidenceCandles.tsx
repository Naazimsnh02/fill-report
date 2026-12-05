"use client";

import { useEffect, useState } from "react";
import { CandleChart, type Candle } from "@/components/report/CandleChart";
import { Skeleton } from "@/components/ui/Skeleton";

type State = { kind: "loading" } | { kind: "ok"; candles: Candle[] } | { kind: "error"; message: string };

export interface CandleSpec {
  pool: string;
  token: string; // token whose USD price the candles give
  referenceUsd: number; // USD price of `token` implied by the pre-trade reference
  fillUsd?: number; // USD price of `token` implied by the user's own fill
  title: string;
}

/**
 * Loads 15 s candles around the fill (CoinGecko pool OHLCV, via our server route) and plots the
 * user's fill price against the price implied by the pre-trade reference.
 */
export function EvidenceCandles({ spec, fillTs }: { spec: CandleSpec; fillTs: number }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const { pool, token } = spec;

  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/api/evidence/candles?pool=${pool}&token=${token}&ts=${fillTs}`, { signal: ctrl.signal })
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error ?? "Couldn’t load candles");
        setState({ kind: "ok", candles: body.candles as Candle[] });
      })
      .catch((e: Error) => {
        if (!ctrl.signal.aborted) setState({ kind: "error", message: e.message });
      });
    return () => ctrl.abort();
  }, [pool, token, fillTs]);

  if (state.kind === "loading") return <Skeleton className="h-40 w-full" />;
  if (state.kind === "error") return <p className="text-xs text-faint">Candles unavailable: {state.message}</p>;
  if (!state.candles.length) return <p className="text-xs text-faint">No candles in this window (the pool didn’t trade).</p>;
  return <CandleChart candles={state.candles} fillTs={fillTs} referenceUsd={spec.referenceUsd} fillUsd={spec.fillUsd} title={spec.title} />;
}
