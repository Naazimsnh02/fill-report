"use client";

import { useState } from "react";
import type { LegAnalysis, SwapAnalysis } from "@/lib/core/types";
import { CandleChart, type Candle } from "@/components/report/CandleChart";
import { ReportView, type ReportViewProps } from "@/components/report/ReportView";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import type { MockReport } from "./mock";

type Scenario = "done" | "analysing" | "loading" | "error" | "empty" | "partial" | "snapshot";

const OPTIONS: { value: Scenario; label: string }[] = [
  { value: "done", label: "Done" },
  { value: "analysing", label: "Analysing" },
  { value: "loading", label: "Loading" },
  { value: "partial", label: "Partial" },
  { value: "error", label: "Error" },
  { value: "empty", label: "Empty" },
  { value: "snapshot", label: "Snapshot" },
];

/** Synthetic 15s candles around the fill so the chart slot can be checked visually. */
function demoCandles(row: SwapAnalysis, leg: LegAnalysis) {
  const cc = leg.crossCheck;
  if (!cc) return null;
  const start = cc.candleStart - 15 * 20;
  let p = cc.candleCloseUsd;
  const candles: Candle[] = Array.from({ length: 28 }, (_, i) => {
    const drift = Math.sin(i * 1.7 + row.swap.slot) * 0.004;
    const o = p;
    const c = p * (1 + drift);
    p = c;
    return [start + i * 15, o, Math.max(o, c) * 1.002, Math.min(o, c) * 0.998, c, 1000];
  });
  const fillUsd = cc.impliedUsd * (1 + (leg.costBps ?? 0) / 10_000);
  return <CandleChart candles={candles} fillTs={row.swap.timestamp} referenceUsd={cc.impliedUsd} fillUsd={fillUsd} />;
}

export function PreviewClient({ report, source }: { report: MockReport; source: "fixture" | "mock" }) {
  const [scenario, setScenario] = useState<Scenario>("done");
  const { payload, rows } = report;
  const half = rows.slice(0, Math.ceil(rows.length / 2));

  const base: Omit<ReportViewProps, "payload" | "rows" | "status" | "progress"> = {
    batchErrors: 0,
    onRetry: () => setScenario("done"),
    renderCandleChart: demoCandles,
    fixItSlot: <p className="text-xs text-faint">fixItSlot</p>,
    shareSlot: <span className="text-xs text-faint">shareSlot</span>,
  };
  const total = { done: rows.length, total: payload.swaps.length };

  const props: ReportViewProps =
    scenario === "analysing"
      ? { ...base, payload, rows: half, status: "analysing", progress: { done: half.length, total: payload.swaps.length } }
      : scenario === "loading"
        ? { ...base, payload: null, rows: [], status: "loading-swaps", progress: { done: 0, total: 0 } }
        : scenario === "error"
          ? { ...base, payload: null, rows: [], status: "error", progress: { done: 0, total: 0 }, error: { message: "CoinGecko rate limit reached. Try again in a minute.", retryable: true } }
          : scenario === "empty"
            ? { ...base, payload: { ...payload, swaps: [], swapsFound: 0, totalTradesSeen: 0, truncated: false }, rows: [], status: "done", progress: { done: 0, total: 0 } }
            : scenario === "partial"
              ? { ...base, payload, rows: half, status: "done", progress: total, batchErrors: 2 }
              : scenario === "snapshot"
                ? { ...base, payload: { ...payload, botLikely: true, botReasons: ["~1,240 swaps/day", "46% of swaps are cyclic (arbitrage-like)"] }, rows, status: "done", progress: total, snapshot: { generatedAt: payload.toSec } }
                : { ...base, payload, rows, status: "done", progress: total };

  return (
    <div className="flex flex-1 flex-col">
      <div className="sticky top-0 z-40 border-b border-line bg-bg/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-3 overflow-x-auto px-4 py-2 sm:px-6">
          <span className="shrink-0 text-[11px] uppercase tracking-wider text-faint">Preview · {source}</span>
          <SegmentedControl label="Preview scenario" options={OPTIONS} value={scenario} onChange={setScenario} size="sm" />
        </div>
      </div>
      <ReportView {...props} />
    </div>
  );
}
