import { describe, expect, it } from "vitest";
import { REC_PARAMS, quantile, recommend, rollupSwap, summarise } from "@/lib/core/report";
import { computeReference, costLeg, gradeLeg } from "@/lib/core/reference";
import type { SwapAnalysis } from "@/lib/core/types";
import { PUMP, SOL, USDC, fees, leg, legAnalysis, oppAt, row, sameAt, sandwich, swap } from "./fixtures";

describe("rollupSwap", () => {
  it("price cost = Σ hop costs; sandwich split out of it (no double counting); unverified ignored", () => {
    // hops $3 (medium) + $2 (high) = $5 ; bands 1 + 0.5 = 1.5 ; notional $1000 → 5/1000 = 50 bps
    // counted sandwich: confirmed $2 ; unverified $10 ignored → impact = 5 − 2 = 3
    const r = rollupSwap(
      swap({ notionalUsd: 1000 }),
      [legAnalysis({ costUsd: 3, confidence: "medium" }), legAnalysis({ costUsd: 2, confidence: "high" })],
      [sandwich({ tier: "confirmed", extractionUsd: 2 }), sandwich({ tier: "unverified", extractionUsd: 10 })],
      null,
      [1, 0.5],
    );
    expect(r.priceCostUsd).toBe(5);
    expect(r.priceBandUsd).toBe(1.5);
    expect(r.priceCostBps).toBe(50);
    expect(r.sandwichUsd).toBe(2);
    expect(r.impactUsd).toBe(3);
    expect(r.confidence).toBe("medium");
    expect(r.included).toBe(true);
    expect(r.exclusionReasons).toEqual([]);
    // impact + sandwich reconstructs price cost exactly
    expect(r.impactUsd! + r.sandwichUsd).toBe(r.priceCostUsd);
  });

  it("probable sandwiches count too", () => {
    const r = rollupSwap(swap(), [legAnalysis({ costUsd: 4 })], [sandwich({ tier: "probable", extractionUsd: 1.5 })], null, [null]);
    expect(r.sandwichUsd).toBe(1.5);
    expect(r.impactUsd).toBe(2.5);
    expect(r.priceBandUsd).toBe(0);
  });

  it("LOW benchmark with a confirmed sandwich: sandwich counted, impact not, exclusion reasons from the low hop", () => {
    const r = rollupSwap(
      swap(),
      [legAnalysis({ confidence: "low", costUsd: 9, reasons: ["No other trades…"] }), legAnalysis({ confidence: "high", reasons: ["fine"] })],
      [sandwich({ tier: "confirmed", extractionUsd: 4 })],
      null,
      [1, 1],
    );
    expect(r.included).toBe(false);
    expect(r.impactUsd).toBeNull();
    expect(r.sandwichUsd).toBe(4);
    expect(r.confidence).toBe("low");
    expect(r.exclusionReasons).toEqual(["No other trades…"]);
  });

  it("missing USD on any hop excludes the swap", () => {
    const r = rollupSwap(swap(), [legAnalysis({ costUsd: 3 }), legAnalysis({ costUsd: null, confidence: "medium" })], [], null, [1, null]);
    expect(r.included).toBe(false);
    expect(r.priceCostUsd).toBeNull();
    expect(r.priceCostBps).toBeNull();
    expect(r.exclusionReasons).toEqual(["USD price missing for at least one hop"]);
  });

  it("no hops → low and excluded", () => {
    const r = rollupSwap(swap(), [], [], null, []);
    expect(r.confidence).toBe("low");
    expect(r.included).toBe(false);
    expect(r.exclusionReasons).toContain("No analysable hops");
  });

  it("duplicate reasons are deduplicated", () => {
    const r = rollupSwap(swap(), [legAnalysis({ confidence: "low", reasons: ["X"] }), legAnalysis({ confidence: "low", reasons: ["X"] })], [], null, []);
    expect(r.exclusionReasons).toEqual(["X"]);
  });

  it("[consistency] an included swap must have a notional, otherwise its cost enters totals with zero volume", () => {
    // Input-side USD missing (fromUsd null) but output-side USD present: costLeg falls back to toUsd and returns a
    // costUsd, while buildSwap leaves notionalUsd null. rollupSwap then marks the swap included with priceCostBps null,
    // so summarise adds its cost to totalUsd/costBpsOfVolume but adds $0 of volume and skips it in the quantiles.
    const L = leg({ fromToken: PUMP, toToken: SOL, fromAmount: "1000000", toAmount: "0.99", fromUsd: null, toUsd: 150 });
    const reference = computeReference({
      leg: L,
      poolTrades: [
        sameAt("0", { fromToken: PUMP, toToken: SOL, fromAmount: "1000000", toAmount: "0.999", slot: 999, timestamp: 9999 }),
        oppAt("0", { fromToken: SOL, toToken: PUMP, fromAmount: "1.001", toAmount: "1000000", slot: 999, timestamp: 9999 }),
        sameAt("0", { fromToken: PUMP, toToken: SOL, fromAmount: "1000000", toAmount: "0.999", slot: 998, timestamp: 9998 }),
      ],
      cutoffSlot: 1000,
      excludeTx: new Set(),
    });
    const c = costLeg(L, reference);
    const g = gradeLeg(L, reference, null, true);
    expect(c.costUsd).not.toBeNull();
    expect(g.confidence).not.toBe("low");
    const r = rollupSwap(
      swap({ legs: [L], inputToken: PUMP, outputToken: SOL, notionalUsd: null }),
      [legAnalysis({ costUsd: c.costUsd, confidence: g.confidence })],
      [],
      null,
      [c.bandUsd],
    );
    // Either exclude the swap or give it a notional — never "included with unknown volume".
    expect(r.included ? r.priceCostBps !== null : true).toBe(true);
  });
});

describe("quantile", () => {
  it("linear interpolation between order statistics", () => {
    expect(quantile([], 0.5)).toBeNull();
    expect(quantile([7], 0.9)).toBe(7);
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5); // pos 1.5
    expect(quantile([1, 2, 3, 4], 0.9)).toBeCloseTo(3.7, 12); // pos 2.7 → 3 + 0.7
    expect(quantile([1, 2, 3, 4], 0)).toBe(1);
    expect(quantile([1, 2, 3, 4], 1)).toBe(4);
  });
});

describe("summarise", () => {
  // R1 included: notional 1000, price cost 5 (50 bps), confirmed sandwich 2 → impact 3, band 1.5, dex raydium, router Jupiter,
  //    fees: payer, base 0.001, priority 0.05, tip 0.1 (tipLamports > 0)
  // R2 included: notional 500, cost 1 (20 bps), impact 1, band 0.5, dex orca, router null,
  //    fees: NOT payer — base 0.001 / priority 0.2 must be ignored; tip 0.3 and terminal 0.02 kept
  // R3 excluded (low), notional 200, probable sandwich 4, priceCost 10 (500 bps, low confidence)
  // R4 excluded, notional 300, unverified sandwich (extraction 50, must not count), no fees
  const R1 = row({
    swap: swap({ txHash: "R1", notionalUsd: 1000, legs: [leg({ dex: "raydium" })] }),
    priceCostUsd: 5, priceCostBps: 50, priceBandUsd: 1.5, sandwichUsd: 2, impactUsd: 3, confidence: "high",
    sandwiches: [sandwich({ tier: "confirmed", extractionUsd: 2 })],
    fees: fees({ walletIsFeePayer: true, baseFeeUsd: 0.001, priorityFeeUsd: 0.05, tipUsd: 0.1, tipLamports: 1000, router: "Jupiter" }),
  });
  const R2 = row({
    swap: swap({ txHash: "R2", notionalUsd: 500, legs: [leg({ dex: "orca" })] }),
    priceCostUsd: 1, priceCostBps: 20, priceBandUsd: 0.5, sandwichUsd: 0, impactUsd: 1, confidence: "medium",
    fees: fees({ walletIsFeePayer: false, baseFeeUsd: 0.001, priorityFeeUsd: 0.2, tipUsd: 0.3, terminalFeeUsd: 0.02, tipLamports: 3000, reconciliation: { ...fees().reconciliation, status: "residual" }, failed: true }),
  });
  const R3 = row({
    swap: swap({ txHash: "R3", notionalUsd: 200 }),
    priceCostUsd: 10, priceCostBps: 500, sandwichUsd: 4, impactUsd: null, included: false, confidence: "low",
    sandwiches: [sandwich({ tier: "probable", extractionUsd: 4 })],
  });
  const R4 = row({
    swap: swap({ txHash: "R4", notionalUsd: 300 }),
    priceCostUsd: null, priceCostBps: null, sandwichUsd: 0, impactUsd: null, included: false, confidence: "medium",
    sandwiches: [sandwich({ tier: "unverified", extractionUsd: 50 })],
  });
  const s = summarise([R1, R2, R3, R4]);

  it("totals: impact 4, sandwich 6 (2 confirmed + 4 probable from an excluded swap), fees gated by fee payer", () => {
    // total = impact 4 + sandwich 6 + priority 0.05 + tips 0.4 + base 0.001 + terminal 0.02 = 10.471
    expect(s.breakdown.impactUsd).toBe(4);
    expect(s.breakdown.sandwichUsd).toBe(6);
    expect(s.breakdown.sandwichProbableUsd).toBe(4);
    expect(s.breakdown.priorityUsd).toBeCloseTo(0.05, 12);
    expect(s.breakdown.baseFeeUsd).toBeCloseTo(0.001, 12);
    expect(s.breakdown.tipsUsd).toBeCloseTo(0.4, 12);
    expect(s.breakdown.terminalFeeUsd).toBeCloseTo(0.02, 12);
    expect(s.totalUsd).toBeCloseTo(10.471, 10);
  });

  it("no double counting: total = Σ included price cost + Σ excluded counted sandwich + fees", () => {
    const fee = 0.05 + 0.4 + 0.001 + 0.02;
    expect(s.totalUsd).toBeCloseTo(5 + 1 + 4 + fee, 10);
  });

  it("volume, band, counts and confidence", () => {
    expect(s.swapsAnalysed).toBe(4);
    expect(s.swapsIncluded).toBe(2);
    expect(s.swapsExcluded).toBe(2);
    expect(s.volumeUsd).toBe(1500);
    expect(s.excludedVolumeUsd).toBe(500);
    // both rows two-sided → quadrature: √(1.5² + 0.5²)
    expect(s.bandUsd).toBeCloseTo(Math.sqrt(2.5), 12);
    expect(s.sandwiches).toEqual({ confirmed: 1, probable: 1, unverified: 1 });
    expect(s.confidence).toEqual({ high: 1, medium: 2, low: 1 });
    expect(s.feesAvailable).toBe(2);
    expect(s.reconciled).toBe(1);
    expect(s.withResidual).toBe(1);
    expect(s.failedCount).toBe(1);
    expect(s.tippedAndSandwiched).toBe(1); // R1 only (R2 tipped but not sandwiched)
  });

  it("costBpsOfVolume uses one population: included swaps (impact + their sandwich) / included volume", () => {
    // included: R1 impact 3 + sandwich 2, R2 impact 1 → (3 + 2 + 1) / 1500 = 0.004 → 40 bps
    // (R3 sandwich 4 is excluded from the ratio because R3 volume is excluded)
    expect(s.costBpsOfVolume).toBe(40);
  });

  it("quantiles over included swaps' bps only: median 35, p90 47", () => {
    // sorted [20, 50]: median pos 0.5 → 35 ; p90 pos 0.9 → 20 + 30 × 0.9 = 47
    expect(s.medianCostBps).toBe(35);
    expect(s.p90CostBps).toBeCloseTo(47, 10);
  });

  it("worst fills by USD: R1 (3+2) > R3 (sandwich 4, impact excluded) > R2 (1); R4 has none", () => {
    expect(s.worst).toEqual(["R1", "R3", "R2"]);
  });

  it("venue and router rows (included swaps only), sorted by cost", () => {
    expect(s.byVenue).toEqual([
      { key: "raydium", swaps: 1, volumeUsd: 1000, costUsd: 5, costBps: 50 },
      { key: "orca", swaps: 1, volumeUsd: 500, costUsd: 1, costBps: 20 },
    ]);
    expect(s.byRouter.map((r) => r.key)).toEqual(["Jupiter", "Direct / unknown"]);
  });

  it("empty input", () => {
    const e = summarise([]);
    expect(e.totalUsd).toBe(0);
    expect(e.costBpsOfVolume).toBeNull();
    expect(e.medianCostBps).toBeNull();
    expect(e.worst).toEqual([]);
  });
});

describe("recommend", () => {
  const LT = { inputToken: PUMP, outputToken: SOL };
  const MJ = { inputToken: SOL, outputToken: USDC };
  const N = REC_PARAMS.minFallback;
  /** Included, non-sandwiched fill with a price cost and no decoded quote. */
  const clean = (bps: number, tok = LT, tx?: string): SwapAnalysis => row({ swap: swap({ ...tok, txHash: tx }), priceCostBps: bps, sandwichUsd: 0 });
  /** Fill with a decoded Jupiter quote. */
  const jup = (shortfall: number, costBps: number, tok = LT, extra: Partial<SwapAnalysis> = {}): SwapAnalysis =>
    row({
      swap: swap({ ...tok, notionalUsd: 100 }),
      priceCostBps: costBps,
      sandwichUsd: 0,
      fees: fees({ jupiter: { slippageBps: 100, platformFeeBps: 0, quotedOutRaw: "1000", receivedOutRaw: "999", shortfallVsQuoteBps: shortfall } }),
      ...extra,
    });
  /** n values whose sorted p90 is easy to read: 0,…,0, then `top` as the last value. */
  const spread = (n: number, top: number) => Array.from({ length: n }, (_, k) => (k === n - 1 ? top : k));

  it("quote basis, per scope: cap = clamp(roundUp25(1.5 × p90 shortfall), 50, 1000)", () => {
    // long-tail shortfalls 0..8, 100 → sorted p90 at pos 8.1 → 8 + 92 × 0.1 = 17.2 → 25.8 → ↑25 = 50
    // major shortfalls 0..8, 400 → p90 = 8 + 392 × 0.1 = 47.2 → 70.8 → ↑25 = 75
    const rows = [...spread(10, 100).map((s) => jup(s, 600, LT)), ...spread(10, 400).map((s) => jup(s, 20, MJ))];
    const caps = recommend(rows).filter((r) => r.id === "slippage-cap");
    expect(caps.map((c) => [c.scope, c.slippageBps, c.basis])).toEqual([
      ["long-tail", 50, "quote-shortfall"],
      ["major", 75, "quote-shortfall"],
    ]);
    expect(caps[0].title).toBe("Cap slippage at 0.50% on long-tail tokens");
    expect(caps[1].title).toBe("Cap slippage at 0.75% on SOL/stablecoin pairs");
    expect(caps[0].detail).toMatch(/not in this sample/); // censoring disclosed
  });

  it("a scope needs ≥ minQuotes decoded quotes; price cost is never mixed into a quote-based cap", () => {
    const rows = [...spread(REC_PARAMS.minQuotes - 1, 5).map((s) => jup(s, 900, LT)), ...spread(REC_PARAMS.minQuotes, 5).map((s) => jup(s, 20, MJ))];
    const caps = recommend(rows).filter((r) => r.id === "slippage-cap");
    expect(caps.map((c) => c.scope)).toEqual(["major"]);
    expect(caps[0].slippageBps).toBe(50);
  });

  it("fallback without enough quotes: pre-trade cost, labelled as an upper bound", () => {
    // long-tail costs 0..8, 100 → p90 17.2 → 50 (floor)
    const cap = recommend(spread(N, 100).map((b) => clean(b))).find((r) => r.id === "slippage-cap")!;
    expect(cap.basis).toBe("pre-trade-cost");
    expect(cap.scope).toBe("long-tail");
    expect(cap.detail).toMatch(/upper bound/);
    // fewer than minFallback long-tail → all clean fills
    const all = recommend([...spread(N - 1, 10).map((b) => clean(b)), clean(10, MJ)]).find((r) => r.id === "slippage-cap")!;
    expect(all.scope).toBe("all");
    expect(all.title).toBe("Cap slippage at 0.50%");
    expect(recommend(spread(N - 1, 10).map((b) => clean(b))).find((r) => r.id === "slippage-cap")).toBeUndefined();
  });

  it("the cap is clamped to 1000 bps and exact multiples of 25 are not bumped", () => {
    expect(recommend(Array.from({ length: N }, () => clean(1000)))[0].slippageBps).toBe(1000); // 1500 → 1000
    expect(recommend(Array.from({ length: N }, () => clean(50)))[0].slippageBps).toBe(75); // 75 stays 75
  });

  it("would-have-reverted: judged against the quote (or extraction ÷ size without one), never against impact", () => {
    const base = spread(10, 20).map((s) => jup(s, 600, LT)); // cap 50 bps
    const rows = [
      ...base,
      // sandwiched with a quote: 80 bps below quote > 50 → reverted
      jup(80, 900, LT, { swap: swap({ ...LT, txHash: "hitQuote", notionalUsd: 100 }), sandwichUsd: 0.8 }),
      // sandwiched without a quote: 448 bps cost (impact elsewhere) but extraction $0.02 on $100 = 2 bps → fills
      row({ swap: swap({ ...LT, txHash: "noQuote", notionalUsd: 100 }), priceCostBps: 448, sandwichUsd: 0.02 }),
      // without a quote, extraction $1 on $100 = 100 bps > 50 → reverted
      row({ swap: swap({ ...LT, txHash: "bigNoQuote", notionalUsd: 100 }), priceCostBps: 300, sandwichUsd: 1 }),
    ];
    const recs = recommend(rows);
    const cap = recs.find((r) => r.id === "slippage-cap")!;
    expect(cap.slippageBps).toBe(50);
    expect(cap.wouldHaveReverted!.txs.sort()).toEqual(["bigNoQuote", "hitQuote"]);
    expect(cap.wouldHaveReverted!.savedUsd).toBeCloseTo(1.8, 10);
    const sand = recs.find((r) => r.id === "sandwich")!;
    expect(sand.title).toBe("3 fills were sandwiched (≥ $1.82 extracted)");
  });

  it("sub-cent sandwich totals read '< $0.01'", () => {
    const r = recommend([row({ swap: swap({ notionalUsd: 100 }), sandwichUsd: 0.004 })]).find((x) => x.id === "sandwich")!;
    expect(r.title).toBe("1 fill was sandwiched (< $0.01 extracted)");
  });

  it("impact, not slippage: on-quote fills that still cost ≥ 300 bps vs the pre-trade price", () => {
    const rows = [jup(-0.5, 596, LT, { impactUsd: 9 }), jup(3, 650, LT, { impactUsd: 4 }), jup(40, 700, LT), jup(2, 100, LT)];
    const r = recommend(rows).find((x) => x.id === "impact")!;
    expect(r.evidenceTxs).toHaveLength(2);
    expect(r.title).toBe("2 fills lost $13.00 to price impact the quote already showed");
  });

  it("tips recommendation only above 10 bps; priority only counted when wallet pays", () => {
    // payer: (0.5 + 0.7)/1000 = 12 bps → shown ; non-payer: 0.7/1000 = 7 bps → not shown
    const payer = recommend([row({ swap: swap({ notionalUsd: 1000 }), fees: fees({ walletIsFeePayer: true, priorityFeeUsd: 0.5, tipUsd: 0.7 }) })]);
    expect(payer.find((r) => r.id === "tips")?.title).toBe("Priority fees and tips cost 0.12% of your volume");
    const nonPayer = recommend([row({ swap: swap({ notionalUsd: 1000 }), fees: fees({ walletIsFeePayer: false, priorityFeeUsd: 0.5, tipUsd: 0.7 }) })]);
    expect(nonPayer.find((r) => r.id === "tips")).toBeUndefined();
  });
});

describe("recommend — merging scopes", () => {
  const jup = (shortfall: number, tok: { inputToken: string; outputToken: string }): SwapAnalysis =>
    row({
      swap: swap({ ...tok, notionalUsd: 100 }),
      priceCostBps: 10,
      sandwichUsd: 0,
      fees: fees({ jupiter: { slippageBps: 100, platformFeeBps: 0, quotedOutRaw: "1000", receivedOutRaw: "999", shortfallVsQuoteBps: shortfall } }),
    });
  it("identical caps in both scopes collapse into one unscoped recommendation", () => {
    const rows = [...Array.from({ length: 10 }, (_, k) => jup(k, { inputToken: PUMP, outputToken: SOL })), ...Array.from({ length: 10 }, (_, k) => jup(k, { inputToken: SOL, outputToken: USDC }))];
    const caps = recommend(rows).filter((r) => r.id === "slippage-cap");
    expect(caps).toHaveLength(1);
    expect(caps[0].scope).toBe("all");
    expect(caps[0].title).toBe("Cap slippage at 0.50%");
    expect(caps[0].detail).toMatch(/Across 20 Jupiter fills/);
  });
});
