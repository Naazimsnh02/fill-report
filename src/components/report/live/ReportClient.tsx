"use client";

import { useCallback, useMemo } from "react";
import type { LegAnalysis, SwapAnalysis } from "@/lib/core/types";
import { recommend, type Recommendation } from "@/lib/core/report";
import { isMajorPair } from "@/lib/core/reference";
import { useReport } from "@/lib/client/useReport";
import { ReportView } from "@/components/report/ReportView";
import { FixItPanel, type FixItPair } from "@/components/fixit/FixItPanel";
import { useOptionalWallet } from "@/components/wallet/WalletProvider";
import { ShareButton } from "./ShareButton";
import { EvidenceCandles, type CandleSpec } from "./EvidenceCandles";
import { ANCHORS } from "@/lib/core/reference";

/**
 * Which candles to chart for a hop: the independent pool used by the sanity check when there is
 * one, otherwise the traded pool itself (its candles include your fill and any sandwich, which is
 * the point: you can see the move against the pre-trade reference line).
 */
function candleSpec(row: SwapAnalysis, leg: LegAnalysis): CandleSpec | null {
  const cc = leg.crossCheck;
  if (cc) return { pool: cc.pool, token: cc.token, referenceUsd: cc.impliedUsd, fillUsd: cc.realisedUsd ?? undefined, title: "Independent pool · 15 s candles around the fill" };
  const l = row.swap.legs.find((x) => x.id === leg.legId);
  if (!l || !leg.reference.rate) return null;
  const ref = Number(leg.reference.rate);
  const realised = Number(leg.realisedRate);
  // Chart the non-anchor token (or the output token when both are anchors), priced in USD.
  const token = !ANCHORS.has(l.toToken) || ANCHORS.has(l.fromToken) ? l.toToken : l.fromToken;
  let referenceUsd: number | null = null;
  let fillUsd: number | null = null;
  if (token === l.toToken && l.fromUsd) {
    referenceUsd = l.fromUsd / ref;
    fillUsd = realised > 0 ? l.fromUsd / realised : null;
  } else if (token === l.fromToken && l.toUsd) {
    referenceUsd = ref * l.toUsd;
    fillUsd = realised * l.toUsd;
  }
  if (!referenceUsd || !Number.isFinite(referenceUsd)) return null;
  return { pool: l.pool, token, referenceUsd, fillUsd: fillUsd ?? undefined, title: "Traded pool · 15 s candles (they include your fill and any sandwich)" };
}
import type { SwapsPayload } from "@/lib/server/report";

/** The wallet's most frequent (input, output) pair within the cap's scope, with a typical size. */
function mostCommonPair(rows: SwapAnalysis[], tokens: SwapsPayload["tokens"], scope: Recommendation["scope"] = "all"): FixItPair | undefined {
  const counts = new Map<string, { n: number; amounts: number[]; input: string; output: string }>();
  for (const r of rows) {
    if (r.swap.shape === "cyclic") continue;
    if (scope !== "all" && (scope === "major") !== isMajorPair(r.swap.inputToken, r.swap.outputToken)) continue;
    const k = `${r.swap.inputToken}>${r.swap.outputToken}`;
    const c = counts.get(k) ?? { n: 0, amounts: [], input: r.swap.inputToken, output: r.swap.outputToken };
    c.n++;
    c.amounts.push(Number(r.swap.inputAmount));
    counts.set(k, c);
  }
  const best = [...counts.values()].sort((a, b) => b.n - a.n)[0];
  if (!best) return undefined;
  best.amounts.sort((a, b) => a - b);
  const median = best.amounts[Math.floor(best.amounts.length / 2)];
  const sym = (a: string) => tokens[a]?.symbol ?? `${a.slice(0, 4)}…`;
  return {
    inputMint: best.input,
    outputMint: best.output,
    inputSymbol: sym(best.input),
    outputSymbol: sym(best.output),
    typicalAmountUi: median > 0 ? String(Number(median.toPrecision(6))) : undefined,
  };
}

/**
 * Pair for the fix-it simulation: the worst sandwiched fill's pair when there is one (the story is
 * "here is that trade again, with a cap"), otherwise the most common pair in the cap's scope.
 */
function fixItPair(rows: SwapAnalysis[], tokens: SwapsPayload["tokens"], scope: Recommendation["scope"]): FixItPair | undefined {
  const hit = rows.filter((r) => r.sandwichUsd > 0 && r.swap.shape !== "cyclic").sort((a, b) => b.sandwichUsd - a.sandwichUsd)[0];
  if (hit) {
    const sym = (a: string) => tokens[a]?.symbol ?? `${a.slice(0, 4)}…`;
    const amt = Number(hit.swap.inputAmount);
    return {
      inputMint: hit.swap.inputToken,
      outputMint: hit.swap.outputToken,
      inputSymbol: sym(hit.swap.inputToken),
      outputSymbol: sym(hit.swap.outputToken),
      typicalAmountUi: amt > 0 ? String(Number(amt.toPrecision(6))) : undefined,
    };
  }
  return mostCommonPair(rows, tokens, scope) ?? mostCommonPair(rows, tokens);
}

export function ReportClient({ wallet, days, snapshot = false }: { wallet: string; days: 7 | 30; snapshot?: boolean }) {
  const report = useReport(wallet, days, snapshot);
  const walletCtx = useOptionalWallet();
  const connected = walletCtx?.address ?? null;
  const done = report.status === "done";

  const recs = useMemo(() => (done ? recommend(report.rows) : []), [done, report.rows]);
  const cap = recs.find((r) => r.id === "slippage-cap");
  const pair = useMemo(
    () => (done && report.payload ? fixItPair(report.rows, report.payload.tokens, cap?.scope) : undefined),
    [done, report.rows, report.payload, cap?.scope],
  );

  const renderCandleChart = useCallback(
    (row: SwapAnalysis, leg: LegAnalysis) => {
      const spec = candleSpec(row, leg);
      return spec ? <EvidenceCandles spec={spec} fillTs={row.swap.timestamp} /> : null;
    },
    [],
  );

  const fixItSlot = done && report.rows.length > 0 ? (
    <FixItPanel
      wallet={wallet}
      connectedWallet={connected}
      recommendedSlippageBps={cap?.slippageBps ?? 100}
      pair={pair}
      wouldHaveReverted={cap?.wouldHaveReverted ? { count: cap.wouldHaveReverted.count, savedUsd: cap.wouldHaveReverted.savedUsd } : undefined}
    />
  ) : null;

  const shareSlot = done && report.payload && report.rows.length > 0 ? (
    <ShareButton wallet={wallet} fromSec={report.payload.fromSec} toSec={report.payload.toSec} days={days} />
  ) : null;

  return (
    <ReportView
      payload={report.payload}
      rows={report.rows}
      status={report.status}
      progress={report.progress}
      error={report.error}
      batchErrors={report.batchErrors}
      onRetry={report.retry}
      fixItSlot={fixItSlot}
      shareSlot={shareSlot}
      renderCandleChart={renderCandleChart}
      snapshot={report.snapshotAt !== null ? { generatedAt: report.snapshotAt, liveHref: `/report/${wallet}?days=${days}` } : null}
    />
  );
}
