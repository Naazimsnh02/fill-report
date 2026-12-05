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
  bandUsd: number; // ± on the price-cost part (conservative linear sum of per-swap bands)
  breakdown: Breakdown;
  costBpsOfVolume: number | null; // (impact + sandwich) / included volume
  medianCostBps: number | null;
  p90CostBps: number | null;
  sandwiches: { confirmed: number; probable: number; unverified: number };
  feesAvailable: number; // swaps with RPC fee data
  reconciled: number;
  withResidual: number;
  failedCount: number;
  byVenue: VenueRow[];
  byRouter: VenueRow[];
  worst: string[]; // tx hashes of the worst fills by USD
  tippedAndSandwiched: number;
  confidence: { high: number; medium: number; low: number };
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
  let band = 0;
  let included = 0;
  let feesAvailable = 0;
  let reconciled = 0;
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
      includedSandwichUsd += r.sandwichUsd;
      volume += r.swap.notionalUsd ?? 0;
      b.impactUsd += r.impactUsd ?? 0;
      band += r.priceBandUsd ?? 0;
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
    bandUsd: band,
    breakdown: b,
    // Same population on both sides: included swaps' (impact + sandwich) over their volume.
    costBpsOfVolume: volume > 0 ? Math.round(((b.impactUsd + includedSandwichUsd) / volume) * 1_000_000) / 100 : null,
    medianCostBps: quantile(bpsList, 0.5),
    p90CostBps: quantile(bpsList, 0.9),
    sandwiches: sand,
    feesAvailable,
    reconciled,
    withResidual,
    failedCount: rows.filter((r) => r.fees?.failed).length,
    byVenue: finish(venue),
    byRouter: finish(router),
    worst,
    tippedAndSandwiched,
    confidence: conf,
  };
}

export interface Recommendation {
  id: "slippage-cap" | "sandwich" | "tips";
  title: string;
  detail: string;
  /** Slippage cap to use in the "fix it" swap, in bps. */
  slippageBps?: number;
  /** What the cap was sized from: Jupiter shortfall vs quote (preferred) or cost vs pre-trade price. */
  basis?: "quote-shortfall" | "pre-trade-cost";
  /** Fills that a cap at slippageBps would have reverted, and what that would have avoided (lower bound). */
  wouldHaveReverted?: { count: number; savedUsd: number; txs: string[] };
  evidenceTxs: string[];
}

const roundUpTo = (x: number, step: number) => Math.ceil(x / step) * step;

/**
 * Three rules, each traceable to rows in the report:
 *  1. slippage cap  = 1.5 × p90 of non-sandwiched long-tail fill costs, clamped to [50, 1000] bps;
 *                     reports which sandwiched fills that cap would have reverted.
 *  2. sandwich exposure summary with the trades involved.
 *  3. priority + tip spend as bps of volume when it exceeds 10 bps.
 */
export function recommend(rows: SwapAnalysis[]): Recommendation[] {
  const recs: Recommendation[] = [];
  const included = rows.filter((r) => r.included && r.priceCostBps !== null);
  const clean = included.filter((r) => r.sandwichUsd === 0);
  const longTail = clean.filter((r) => !isMajorPair(r.swap.inputToken, r.swap.outputToken));
  // Slippage is enforced against the quote, and the quote already prices in impact and LP fees. So when we
  // decoded enough Jupiter quotes, size the cap from the shortfall vs quote; otherwise fall back to the
  // cost vs the pre-trade price (an upper bound, since it also contains impact and fees).
  const quoted = rows.filter((r) => r.sandwichUsd === 0 && typeof r.fees?.jupiter?.shortfallVsQuoteBps === "number");
  const useQuote = quoted.length >= 5;
  const base = useQuote ? quoted : longTail.length >= 5 ? longTail : clean;
  const metric = (r: SwapAnalysis) => (useQuote ? (r.fees!.jupiter!.shortfallVsQuoteBps as number) : (r.priceCostBps as number));

  if (base.length >= 3) {
    const sorted = base.map((r) => Math.max(0, metric(r))).sort((a, b) => a - b);
    const p90 = quantile(sorted, 0.9) ?? 0;
    const cap = Math.min(1000, Math.max(50, roundUpTo(p90 * 1.5, 25)));
    const settings = rows.map((r) => r.fees?.jupiter?.slippageBps).filter((x): x is number => typeof x === "number").sort((a, b) => a - b);
    const medSetting = quantile(settings, 0.5);
    // A slippage cap is measured against the quote, so use the decoded Jupiter shortfall when we have it;
    // otherwise fall back to the cost against the pre-trade price (which also includes LP fee and impact).
    const vsQuote = (r: SwapAnalysis) => r.fees?.jupiter?.shortfallVsQuoteBps ?? (r.confidence !== "low" ? r.priceCostBps : null);
    const sandwiched = rows.filter((r) => r.sandwichUsd > 0 && (vsQuote(r) ?? -Infinity) > cap);
    recs.push({
      id: "slippage-cap",
      title: `Cap slippage at ${(cap / 100).toFixed(cap % 100 ? 2 : 1)}%${!useQuote && base === longTail ? " on long-tail tokens" : ""}`,
      detail:
        (useQuote
          ? `Across ${base.length} Jupiter fills we decoded, 90% landed within ${(p90 / 100).toFixed(2)}% of the quoted output, so a ${(cap / 100).toFixed(2)}% cap leaves room for normal execution`
          : `90% of your clean fills cost ≤ ${(p90 / 100).toFixed(2)}% against the pre-trade price, so a ${(cap / 100).toFixed(2)}% cap leaves room for normal execution`) +
        (medSetting !== null ? `. Your median Jupiter slippage setting was ${(medSetting / 100).toFixed(2)}%.` : ".") +
        (sandwiched.length ? ` At the observed fill sizes, ${sandwiched.length} sandwiched fill(s) would have reverted instead of filling.` : ""),
      slippageBps: cap,
      basis: useQuote ? "quote-shortfall" : "pre-trade-cost",
      wouldHaveReverted: {
        count: sandwiched.length,
        savedUsd: sandwiched.reduce((s, r) => s + r.sandwichUsd, 0),
        txs: sandwiched.map((r) => r.swap.txHash),
      },
      evidenceTxs: base.slice(0, 20).map((r) => r.swap.txHash),
    });
  }

  const hit = rows.filter((r) => r.sandwichUsd > 0);
  if (hit.length) {
    const usd = hit.reduce((s, r) => s + r.sandwichUsd, 0);
    const sizes = hit.map((r) => r.swap.notionalUsd ?? 0).sort((a, b) => a - b);
    recs.push({
      id: "sandwich",
      title: `${hit.length} fill${hit.length > 1 ? "s were" : " was"} sandwiched (≥ $${usd.toFixed(2)} extracted)`,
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
