"use client";

import { BookOpen } from "lucide-react";
import { useCallback, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { recommend, summarise } from "@/lib/core/report";
import type { LegAnalysis, SwapAnalysis } from "@/lib/core/types";
import type { SwapsPayload } from "@/lib/server/report";
import { CoinGeckoAttribution } from "@/components/brand/CoinGeckoAttribution";
import { Logo } from "@/components/brand/Logo";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { EvidenceDrawer } from "./EvidenceDrawer";
import { FillsTable, type FillFilter } from "./FillsTable";
import { HeroTotal } from "./HeroTotal";
import { MethodologyDrawer } from "./MethodologyDrawer";
import { Recommendations } from "./Recommendations";
import { ReportHeader } from "./ReportHeader";
import { NoSwapsState, ReportErrorBanner, ReportSkeleton } from "./ReportStates";
import { StatGrid } from "./StatGrid";
import { VenueBreakdown } from "./VenueBreakdown";
import { WorstFills } from "./WorstFills";

export type ReportStatus = "loading-swaps" | "analysing" | "done" | "error";

export interface ReportViewProps {
  payload: SwapsPayload | null;
  rows: SwapAnalysis[];
  status: ReportStatus;
  progress: { done: number; total: number };
  error?: { message: string; retryable?: boolean } | null;
  /** Analysis batches that failed; their swaps have no row. */
  batchErrors: number;
  onRetry: () => void;
  snapshot?: { generatedAt: number; liveHref?: string } | null;
  fixItSlot?: ReactNode;
  shareSlot?: ReactNode;
  /** Optional per-hop chart rendered in the evidence drawer's cross-check block. */
  renderCandleChart?: (row: SwapAnalysis, leg: LegAnalysis) => ReactNode;
}

function scrollToFills() {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.getElementById("fills")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

function HeroSkeleton() {
  return (
    <Card className="space-y-5 p-6 sm:p-7" aria-busy="true">
      <Skeleton className="h-4 w-44" />
      <Skeleton className="h-12 w-56" />
      <Skeleton className="h-2.5 w-full rounded-full" />
    </Card>
  );
}

export function ReportView({
  payload,
  rows,
  status,
  progress,
  error,
  batchErrors,
  onRetry,
  snapshot,
  fixItSlot,
  shareSlot,
  renderCandleChart,
}: ReportViewProps) {
  const [selectedTx, setSelectedTx] = useState<string | null>(null);
  const [methodologyOpen, setMethodologyOpen] = useState(false);
  const [filter, setFilter] = useState<FillFilter>("all");

  // Dialogs are transient: close them when the route is hidden by Activity.
  useLayoutEffect(
    () => () => {
      setSelectedTx(null);
      setMethodologyOpen(false);
    },
    [],
  );

  const summary = useMemo(() => summarise(rows), [rows]);
  const recs = useMemo(() => recommend(rows), [rows]);
  const rowsByTx = useMemo(() => new Map(rows.map((r) => [r.swap.txHash, r])), [rows]);
  const selected = selectedTx ? (rowsByTx.get(selectedTx) ?? null) : null;
  const pending = status === "loading-swaps" || status === "analysing";

  const showExcluded = useCallback(() => {
    setFilter("excluded");
    requestAnimationFrame(scrollToFills);
  }, []);
  const closeEvidence = useCallback(() => setSelectedTx(null), []);
  const closeMethodology = useCallback(() => setMethodologyOpen(false), []);

  let body: ReactNode;
  if (!payload) {
    body =
      status === "error" ? (
        <Card>
          <ErrorState
            title="Couldn’t load this wallet"
            message={error?.message ?? "The data source didn’t respond."}
            onRetry={error?.retryable === false ? undefined : onRetry}
          />
        </Card>
      ) : (
        <ReportSkeleton />
      );
  } else if (payload.swaps.length === 0) {
    body = (
      <>
        <ReportHeader payload={payload} analysing={false} progress={progress} snapshot={snapshot} />
        <NoSwapsState wallet={payload.wallet} windowDays={payload.windowDays} />
      </>
    );
  } else if (status === "error" && rows.length === 0) {
    body = (
      <>
        <ReportHeader payload={payload} analysing={false} progress={progress} snapshot={snapshot} />
        <Card>
          <ErrorState
            title="Analysis failed"
            message={error?.message ?? "We found your swaps but couldn’t analyse them."}
            onRetry={error?.retryable === false ? undefined : onRetry}
          />
        </Card>
      </>
    );
  } else {
    const missing = payload.swaps.length - rows.length;
    const hasRows = rows.length > 0;
    body = (
      <>
        <ReportHeader payload={payload} analysing={status === "analysing"} progress={progress} snapshot={snapshot} />
        {status === "error" && error && <ReportErrorBanner message={error.message} retryable={error.retryable !== false} onRetry={onRetry} />}
        {batchErrors > 0 && !pending && (
          <ReportErrorBanner
            message={`Partial results: ${batchErrors} analysis batch${batchErrors > 1 ? "es" : ""} failed, so ${missing} swap${missing === 1 ? " is" : "s are"} missing from the totals below.`}
            retryable
            onRetry={onRetry}
          />
        )}
        {hasRows ? (
          <>
            <HeroTotal summary={summary} totalSwaps={payload.swaps.length} pending={pending} onShowExcluded={showExcluded} />
            <StatGrid summary={summary} />
            <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
              <Recommendations recs={recs} fixItSlot={fixItSlot} />
              <WorstFills txs={summary.worst} rowsByTx={rowsByTx} tokens={payload.tokens} onSelect={setSelectedTx} />
            </div>
            <VenueBreakdown byVenue={summary.byVenue} byRouter={summary.byRouter} />
          </>
        ) : (
          <HeroSkeleton />
        )}
        <FillsTable
          swaps={payload.swaps}
          rowsByTx={rowsByTx}
          tokens={payload.tokens}
          pending={pending}
          filter={filter}
          onFilterChange={setFilter}
          onSelect={setSelectedTx}
        />
      </>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 sm:px-6">
      <nav aria-label="Report" className="flex items-center justify-between gap-3 py-5">
        <Logo />
        <div className="flex items-center gap-2">
          {shareSlot}
          <Button variant="ghost" size="sm" onClick={() => setMethodologyOpen(true)} aria-label="Methodology">
            <BookOpen aria-hidden className="size-3.5" />
            <span className="hidden sm:inline">Methodology</span>
          </Button>
        </div>
      </nav>
      <main className="flex-1 space-y-6 pb-16 pt-2">{body}</main>
      <footer className="flex flex-col gap-2 border-t border-line py-6 text-[11px] text-faint sm:flex-row sm:items-center sm:justify-between">
        <p>Read-only analysis of public on-chain data. Not financial advice.</p>
        <CoinGeckoAttribution />
      </footer>

      <EvidenceDrawer
        row={selected}
        tokens={payload?.tokens ?? {}}
        onClose={closeEvidence}
        candleChartSlot={selected && renderCandleChart ? (leg: LegAnalysis) => renderCandleChart(selected, leg) : undefined}
      />
      <MethodologyDrawer open={methodologyOpen} onClose={closeMethodology} />
    </div>
  );
}
