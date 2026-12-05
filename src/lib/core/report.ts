import type { Confidence, FeeAnalysis, LegAnalysis, Sandwich, Swap, SwapAnalysis } from "./types";
import { isMajorPair } from "./reference";

const RANK: Record<Confidence, number> = { high: 2, medium: 1, low: 0 };
const minConfidence = (xs: Confidence[]): Confidence =>
  xs.reduce<Confidence>((a, b) => (RANK[b] < RANK[a] ? b : a), "high");

/**
 * Swap-level rollup. Price cost is the sum of hop costs vs their pre-trade
 * references (it already contains any sandwich loss, LP fees and price impact).
 * Evidenced sandwich extraction is split out of it; the rest is "impact".
 * A swap's price cost counts in totals only if every hop has medium/high evidence.
 * Sandwich extraction counts whenever the sandwich itself is confirmed or probable,
 * because it is measured from the attacker's trades, not from the benchmark.
 */
export function rollupSwap(swap: Swap, legs: LegAnalysis[], sandwiches: Sandwich[], fees: FeeAnalysis | null, legBandsUsd: (number | null)[]): SwapAnalysis {
  const counted = sandwiches.filter((s) => s.tier === "confirmed" || s.tier === "probable");
  const sandwichUsd = counted.reduce((s, x) => s + (x.extractionUsd ?? 0), 0);
  const confidence = legs.length ? minConfidence(legs.map((l) => l.confidence)) : "low";
  const exclusionReasons: string[] = [];

  let priceCostUsd: number | null = null;
  let priceBandUsd: number | null = null;
  if (legs.length && legs.every((l) => l.costUsd !== null)) {
    priceCostUsd = legs.reduce((s, l) => s + (l.costUsd as number), 0);
    priceBandUsd = legBandsUsd.reduce<number>((s, b) => s + (b ?? 0), 0);
  }
  if (swap.shape === "cyclic") {
    exclusionReasons.push("Arbitrage-like cyclic route: CoinGecko may report only part of it, so its cost is not counted");
  }
  if (confidence === "low") {
    for (const l of legs) if (l.confidence === "low") exclusionReasons.push(...l.reasons);
  } else if (priceCostUsd === null) {
    exclusionReasons.push("USD price missing for at least one hop");
  } else if (!swap.notionalUsd) {
    exclusionReasons.push("USD size of the swap is unknown");
  }
  if (!legs.length) exclusionReasons.push("No analysable hops");

  const included = swap.shape !== "cyclic" && confidence !== "low" && priceCostUsd !== null && Boolean(swap.notionalUsd);
  const priceCostBps =
    priceCostUsd !== null && swap.notionalUsd ? Math.round((priceCostUsd / swap.notionalUsd) * 1_000_000) / 100 : null;

  return {
    swap,
    legs,
    sandwiches,
    fees,
    priceCostUsd,
    priceCostBps,
    priceBandUsd,
    sandwichUsd,
    impactUsd: included ? (priceCostUsd as number) - sandwichUsd : null,
    confidence,
    included,
    exclusionReasons: [...new Set(exclusionReasons)],
  };
}

export interface Breakdown {
  impactUsd: number; // price impact + LP fees + slippage (included swaps, net of sandwich)
  sandwichUsd: number; // evidenced extraction, lower bound
  sandwichProbableUsd: number; // part of sandwichUsd from "probable" tier
  priorityUsd: number;
  tipsUsd: number;
  baseFeeUsd: number;
  terminalFeeUsd: number;
}

export interface VenueRow {
  key: string;
  swaps: number;
  volumeUsd: number;
  costUsd: number;
  costBps: number | null;
}

export interface ReportSummary {
  swapsAnalysed: number;
  swapsIncluded: number;
  swapsExcluded: number;
  excludedVolumeUsd: number;
  volumeUsd: number; // notional of included swaps
  totalUsd: number; // headline hidden cost
  /** ± on the price-cost part: two-sided rows combine in quadrature (independent errors); one-sided
   *  rows add linearly (their possible fee bias points the same way on every row). */
  bandUsd: number;
  breakdown: Breakdown;
  costBpsOfVolume: number | null; // (impact + sandwich) / included volume
  medianCostBps: number | null;
  p90CostBps: number | null;
  sandwiches: { confirmed: number; probable: number; unverified: number };
  feesAvailable: number; // swaps with RPC fee data
  reconciled: number; // exact + attributed
  reconciledExact: number;
  reconciledAttributed: number;
  withResidual: number;
  failedCount: number;
  byVenue: VenueRow[];
  byRouter: VenueRow[];
  worst: string[]; // tx hashes of the worst fills by USD
  tippedAndSandwiched: number;
  confidence: { high: number; medium: number; low: number };
  /** Confidence among swaps whose price cost is in the totals. */
  includedConfidence: { high: number; medium: number };
}

export function quantile(sorted: number[], q: number): number | null {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function summarise(rows: SwapAnalysis[]): ReportSummary {
  const b: Breakdown = { impactUsd: 0, sandwichUsd: 0, sandwichProbableUsd: 0, priorityUsd: 0, tipsUsd: 0, baseFeeUsd: 0, terminalFeeUsd: 0 };
  let volume = 0;
  let excludedVolume = 0;
  let bandSq = 0;
  let bandLinear = 0;
  let included = 0;
  let feesAvailable = 0;
  let reconciled = 0;
  let reconciledExact = 0;
  let reconciledAttributed = 0;
  const includedConf = { high: 0, medium: 0 };
  let withResidual = 0;
  let tippedAndSandwiched = 0;
  let includedSandwichUsd = 0;
  const sand = { confirmed: 0, probable: 0, unverified: 0 };
  const conf = { high: 0, medium: 0, low: 0 };
  const bpsList: number[] = [];
  const venue = new Map<string, VenueRow>();
  const router = new Map<string, VenueRow>();

  const bump = (m: Map<string, VenueRow>, key: string, vol: number, cost: number) => {
    const r = m.get(key) ?? { key, swaps: 0, volumeUsd: 0, costUsd: 0, costBps: null };
    r.swaps++;
    r.volumeUsd += vol;
    r.costUsd += cost;
    m.set(key, r);
  };

  for (const r of rows) {
    conf[r.confidence]++;
    for (const s of r.sandwiches) sand[s.tier === "confirmed" ? "confirmed" : s.tier === "probable" ? "probable" : "unverified"]++;
    b.sandwichUsd += r.sandwichUsd;
    b.sandwichProbableUsd += r.sandwiches.filter((s) => s.tier === "probable").reduce((x, s) => x + (s.extractionUsd ?? 0), 0);

    if (r.included) {
      included++;
      if (r.confidence === "high") includedConf.high++;
      else if (r.confidence === "medium") includedConf.medium++;
      includedSandwichUsd += r.sandwichUsd;
      volume += r.swap.notionalUsd ?? 0;
      b.impactUsd += r.impactUsd ?? 0;
      const twoSided = r.legs.every((l) => l.reference.method === "two-sided-mid");
      if (twoSided) bandSq += (r.priceBandUsd ?? 0) ** 2;
      else bandLinear += r.priceBandUsd ?? 0;
      if (r.priceCostBps !== null) bpsList.push(r.priceCostBps);
      const cost = (r.impactUsd ?? 0) + r.sandwichUsd;
      const dexes = new Set(r.swap.legs.map((l) => l.dex));
      bump(venue, dexes.size > 1 ? "Multi-venue route" : r.swap.legs[0].dex, r.swap.notionalUsd ?? 0, cost);
      bump(router, r.fees?.router ?? "Direct / unknown", r.swap.notionalUsd ?? 0, cost);
    } else {
      excludedVolume += r.swap.notionalUsd ?? 0;
    }

    const f = r.fees;
    if (f?.available) {
      feesAvailable++;
      if (f.walletIsFeePayer) {
        b.baseFeeUsd += f.baseFeeUsd;
        b.priorityUsd += f.priorityFeeUsd;
      }
      b.tipsUsd += f.tipUsd;
      b.terminalFeeUsd += f.terminalFeeUsd;
      if (f.reconciliation.status === "reconciled" || f.reconciliation.status === "attributed") reconciled++;
      if (f.reconciliation.status === "reconciled") reconciledExact++;
      if (f.reconciliation.status === "attributed") reconciledAttributed++;
      if (f.reconciliation.status === "residual") withResidual++;
      if (f.tipLamports > 0 && r.sandwichUsd > 0) tippedAndSandwiched++;
    }
  }

  const finish = (m: Map<string, VenueRow>) =>
    [...m.values()]
      .map((r) => ({ ...r, costBps: r.volumeUsd > 0 ? Math.round((r.costUsd / r.volumeUsd) * 1_000_000) / 100 : null }))
      .sort((x, y) => y.costUsd - x.costUsd);

  bpsList.sort((x, y) => x - y);
  const worst = [...rows]
    .map((r) => ({ tx: r.swap.txHash, usd: (r.included ? (r.impactUsd ?? 0) : 0) + r.sandwichUsd }))
    .filter((x) => x.usd > 0)
    .sort((x, y) => y.usd - x.usd)
    .slice(0, 10)
    .map((x) => x.tx);

  const totalUsd = b.impactUsd + b.sandwichUsd + b.priorityUsd + b.tipsUsd + b.baseFeeUsd + b.terminalFeeUsd;
  return {
    swapsAnalysed: rows.length,
    swapsIncluded: included,
    swapsExcluded: rows.length - included,
    excludedVolumeUsd: excludedVolume,
    volumeUsd: volume,
    totalUsd,
    bandUsd: Math.sqrt(bandSq) + bandLinear,
    breakdown: b,
    // Same population on both sides: included swaps' (impact + sandwich) over their volume.
    costBpsOfVolume: volume > 0 ? Math.round(((b.impactUsd + includedSandwichUsd) / volume) * 1_000_000) / 100 : null,
    medianCostBps: quantile(bpsList, 0.5),
    p90CostBps: quantile(bpsList, 0.9),
    sandwiches: sand,
    feesAvailable,
    reconciled,
    reconciledExact,
    reconciledAttributed,
    withResidual,
    failedCount: rows.filter((r) => r.fees?.failed).length,
    byVenue: finish(venue),
    byRouter: finish(router),
    worst,
    tippedAndSandwiched,
    confidence: conf,
    includedConfidence: includedConf,
  };
}

export interface Recommendation {
  id: "slippage-cap" | "impact" | "sandwich" | "tips";
  title: string;
  detail: string;
  /** Slippage cap to use in the "fix it" swap, in bps. */
  slippageBps?: number;
  /** What the cap was sized from: Jupiter shortfall vs quote (preferred) or cost vs pre-trade price. */
  basis?: "quote-shortfall" | "pre-trade-cost";
  /** Which fills the cap applies to: SOL/stablecoin pairs, long-tail tokens, or all. */
  scope?: "major" | "long-tail" | "all";
  /** Fills that a cap at slippageBps would have reverted, and what that would have avoided (lower bound). */
  wouldHaveReverted?: { count: number; savedUsd: number; txs: string[] };
  evidenceTxs: string[];
}

const roundUpTo = (x: number, step: number) => Math.ceil(x / step) * step;
const pct = (bps: number) => `${(bps / 100).toFixed(bps % 100 ? 2 : 1)}%`;

export const REC_PARAMS = {
  /** Decoded Jupiter quotes needed in a scope before we size a cap from them. */
  minQuotes: 10,
  /** Included fills needed before we fall back to sizing from cost vs pre-trade price. */
  minFallback: 10,
  capMinBps: 50,
  capMaxBps: 1000,
  /** "Impact, not slippage": landed within this of the quote… */
  impactQuoteTolBps: 25,
  /** …but cost this much against the pre-trade price. */
  impactMinCostBps: 300,
} as const;

type Scope = "major" | "long-tail" | "all";
const inScope = (r: SwapAnalysis, scope: Scope) =>
  scope === "all" || (scope === "major") === isMajorPair(r.swap.inputToken, r.swap.outputToken);
const scopeLabel = (scope: Scope) => (scope === "major" ? " on SOL/stablecoin pairs" : scope === "long-tail" ? " on long-tail tokens" : "");

/**
 * Rules, each traceable to rows in the report:
 *  1. slippage cap per scope (major pairs / long-tail) = clamp(roundUp25(1.5 × p90 of the shortfall vs
 *     Jupiter's quote on non-sandwiched fills), 50, 1000) when ≥ 10 quotes were decoded in that scope.
 *     Without enough quotes, fall back to p90 of cost vs the pre-trade price (an upper bound: it also
 *     contains price impact the quote would have shown). Reports which counted sandwiches that cap
 *     would have reverted, judged against the quote (or extraction ÷ size when there is no quote).
 *  2. "impact, not slippage" when fills landed on the quote but still cost a lot vs the pre-trade price.
 *  3. sandwich exposure summary with the trades involved.
 *  4. priority + tip spend as bps of volume when it exceeds 10 bps.
 */
export function recommend(rows: SwapAnalysis[]): Recommendation[] {
  const recs: Recommendation[] = [];
  const settings = rows.map((r) => r.fees?.jupiter?.slippageBps).filter((x): x is number => typeof x === "number").sort((a, b) => a - b);
  const medSetting = quantile(settings, 0.5);
  const shortfall = (r: SwapAnalysis) => r.fees?.jupiter?.shortfallVsQuoteBps;
  const quotedClean = rows.filter((r) => r.sandwichUsd === 0 && typeof shortfall(r) === "number");

  const capRec = (scope: Scope, base: SwapAnalysis[], basis: "quote-shortfall" | "pre-trade-cost"): Recommendation => {
    const metric = (r: SwapAnalysis) => (basis === "quote-shortfall" ? (shortfall(r) as number) : (r.priceCostBps as number));
    const sorted = base.map((r) => Math.max(0, metric(r))).sort((a, b) => a - b);
    const p90 = quantile(sorted, 0.9) ?? 0;
    const cap = Math.min(REC_PARAMS.capMaxBps, Math.max(REC_PARAMS.capMinBps, roundUpTo(p90 * 1.5, 25)));
    // A cap reverts a fill when the fill landed further below the quote than the cap. With no decoded
    // quote, the sandwich's own extraction as a share of size is the part a quote would not have shown.
    const vsQuote = (r: SwapAnalysis) => {
      const s = shortfall(r);
      if (typeof s === "number") return s;
      return r.swap.notionalUsd ? (r.sandwichUsd / r.swap.notionalUsd) * 10_000 : null;
    };
    const reverted = rows.filter((r) => r.sandwichUsd > 0 && inScope(r, scope) && (vsQuote(r) ?? -Infinity) > cap);
    const lead =
      basis === "quote-shortfall"
        ? `Across ${base.length} Jupiter fills${scopeLabel(scope)}, 90% landed within ${pct(Math.round(p90 * 100) / 100)} of the quoted output, so a ${pct(cap)} cap leaves room for normal execution.`
        : `We could not decode enough Jupiter quotes, so this is sized from cost against the pre-trade price, an upper bound that also includes price impact: 90% of your clean fills${scopeLabel(scope)} cost ≤ ${pct(Math.round(p90 * 100) / 100)}.`;
    return {
      id: "slippage-cap",
      title: `Cap slippage at ${pct(cap)}${scopeLabel(scope)}`,
      detail:
        lead +
        (medSetting !== null ? ` Your median Jupiter setting was ${pct(medSetting)}.` : "") +
        (basis === "quote-shortfall" ? " Fills that broke your setting reverted and are not in this sample, so treat the cap as a floor to test, not a guarantee." : "") +
        (reverted.length ? ` ${reverted.length} sandwiched fill${reverted.length > 1 ? "s" : ""} would likely have reverted instead of filling.` : ""),
      slippageBps: cap,
      basis,
      scope,
      wouldHaveReverted: { count: reverted.length, savedUsd: reverted.reduce((s, r) => s + r.sandwichUsd, 0), txs: reverted.map((r) => r.swap.txHash) },
      evidenceTxs: base.slice(0, 20).map((r) => r.swap.txHash),
    };
  };

  const scopes: Scope[] = ["long-tail", "major"];
  const perScope = scopes
    .map((scope) => ({ scope, base: quotedClean.filter((r) => inScope(r, scope)) }))
    .filter((x) => x.base.length >= REC_PARAMS.minQuotes)
    .map((x) => capRec(x.scope, x.base, "quote-shortfall"));
  // Same cap in both scopes → one recommendation over all decoded quotes.
  if (perScope.length === 2 && perScope[0].slippageBps === perScope[1].slippageBps) recs.push(capRec("all", quotedClean, "quote-shortfall"));
  else recs.push(...perScope);
  if (!recs.length) {
    const clean = rows.filter((r) => r.included && r.priceCostBps !== null && r.sandwichUsd === 0);
    const longTail = clean.filter((r) => inScope(r, "long-tail"));
    if (longTail.length >= REC_PARAMS.minFallback) recs.push(capRec("long-tail", longTail, "pre-trade-cost"));
    else if (clean.length >= REC_PARAMS.minFallback) recs.push(capRec("all", clean, "pre-trade-cost"));
  }

  // Impact, not slippage: the quote itself priced the loss, so a tighter cap would not help.
  const impact = rows.filter(
    (r) =>
      r.included &&
      typeof shortfall(r) === "number" &&
      Math.abs(shortfall(r) as number) <= REC_PARAMS.impactQuoteTolBps &&
      (r.priceCostBps ?? 0) >= REC_PARAMS.impactMinCostBps,
  );
  if (impact.length) {
    const usd = impact.reduce((s, r) => s + (r.impactUsd ?? 0), 0);
    recs.push({
      id: "impact",
      title: `${impact.length} fill${impact.length > 1 ? "s" : ""} lost $${usd.toFixed(2)} to price impact the quote already showed`,
      detail: `These landed on Jupiter's quote yet cost ≥ ${pct(REC_PARAMS.impactMinCostBps)} against the pre-trade price: the pool was too thin for the size. Slippage settings can't fix that; trade smaller, split over time, or use a deeper pool.`,
      evidenceTxs: impact.map((r) => r.swap.txHash),
    });
  }

  const hit = rows.filter((r) => r.sandwichUsd > 0);
  if (hit.length) {
    const usd = hit.reduce((s, r) => s + r.sandwichUsd, 0);
    const sizes = hit.map((r) => r.swap.notionalUsd ?? 0).sort((a, b) => a - b);
    recs.push({
      id: "sandwich",
      title: `${hit.length} fill${hit.length > 1 ? "s were" : " was"} sandwiched (${usd < 0.01 ? "< $0.01" : `≥ $${usd.toFixed(2)}`} extracted)`,
      detail: `Sandwiched fills ranged from $${sizes[0].toFixed(0)} to $${sizes[sizes.length - 1].toFixed(0)}. Tighter slippage limits what an attacker can take; for larger trades use a route that sends through a protected (private) path.`,
      evidenceTxs: hit.map((r) => r.swap.txHash),
    });
  }

  const withFees = rows.filter((r) => r.fees?.available && r.swap.notionalUsd);
  const spend = withFees.reduce((s, r) => s + (r.fees!.walletIsFeePayer ? r.fees!.priorityFeeUsd : 0) + r.fees!.tipUsd, 0);
  const vol = withFees.reduce((s, r) => s + (r.swap.notionalUsd ?? 0), 0);
  if (vol > 0) {
    const bps = (spend / vol) * 10_000;
    if (bps > 10) {
      recs.push({
        id: "tips",
        title: `Priority fees and tips cost ${(bps / 100).toFixed(2)}% of your volume`,
        detail: `You paid $${spend.toFixed(2)} to land $${vol.toFixed(0)} of swaps. On small trades a fixed tip is a large share; consider a lower priority setting when speed isn't critical.`,
        evidenceTxs: withFees
          .sort((a, b) => b.fees!.priorityFeeUsd + b.fees!.tipUsd - (a.fees!.priorityFeeUsd + a.fees!.tipUsd))
          .slice(0, 10)
          .map((r) => r.swap.txHash),
      });
    }
  }
  return recs;
}
