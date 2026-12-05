import Big from "big.js";
import { describe, expect, it } from "vitest";
import {
  REF_PARAMS,
  buildCrossCheck,
  computeReference,
  costLeg,
  gradeLeg,
  rateInDirection,
} from "@/lib/core/reference";
import type { CrossCheck, PoolTrade } from "@/lib/core/types";
import { OTHER, PUMP, SOL, USDC, USDT, leg, oppAt, pt, ref, sameAt } from "./fixtures";

/**
 * Base scenario (SOL→USDC hop at slot 1000, ts 10 000):
 *   same side (SOL→USDC, rate = to/from):  99.8 @997, 99.7 @996, 99.9 @995, 90 @994 (4th newest → unused)
 *   opposite (USDC→SOL, rate = from/to):  100.2 @999, 100.3 @998, 100.1 @996
 *   median same = 99.8, median opp = 100.2
 *   geometric mid = √(99.8 × 100.2) = √9999.96 = 100·√(1 − 4e−6) ≈ 99.9998 − 2e−10 = 99.9997999998
 *   half-spread = |100.2 − 99.8| / 2 / 99.9998 = 0.2/99.9998 = 20.00004 bps
 *   dispersion same = (99.9 − 99.7)/2/99.8 = 10.02 bps; opp = 0.1/100.2 = 9.98 bps
 *   band = max(20.00004, 10.02, 9.98) → rounded to 0.1 → 20.0
 *   newest used = slot 999, ts 9999 → ageSlots 1, ageSeconds 1
 */
const MID = 99.9997999998;
function baseTrades(): PoolTrade[] {
  return [
    sameAt("99.8", { slot: 997, timestamp: 9997 }),
    sameAt("99.7", { slot: 996, timestamp: 9996 }),
    sameAt("99.9", { slot: 995, timestamp: 9995 }),
    sameAt("90", { slot: 994, timestamp: 9994 }),
    oppAt("100.2", { slot: 999, timestamp: 9999 }),
    oppAt("100.3", { slot: 998, timestamp: 9998 }),
    oppAt("100.1", { slot: 996, timestamp: 9996 }),
  ];
}
const userLeg = leg({ fromAmount: "10", toAmount: "997", fromUsd: 100, toUsd: 1 });
const baseRef = () => computeReference({ leg: userLeg, poolTrades: baseTrades(), cutoffSlot: 1000, excludeTx: new Set(["userTx"]) });

describe("computeReference — two-sided mid", () => {
  it("uses the geometric mid of per-side medians of the last 3 trades", () => {
    const r = baseRef();
    expect(r.method).toBe("two-sided-mid");
    expect(Number(r.rate)).toBeCloseTo(MID, 9);
    expect(r.bandBps).toBe(20);
    expect(r.ageSlots).toBe(1);
    expect(r.ageSeconds).toBe(1);
    // all 7 eligible trades are within 60 s of the fill (ts ≥ 9940)
    expect(r.tradesPrior60s).toBe(7);
    expect(r.cutoffSlot).toBe(1000);
    // 3 same + 3 opposite; the 4th same-side trade (rate 90) must not be in the evidence
    expect(r.evidence).toHaveLength(6);
    expect(r.evidence.filter((e) => e.side === "same")).toHaveLength(3);
    expect(r.evidence.some((e) => Number(e.rate) === 90)).toBe(false);
  });

  it("ignores trades at/after the cutoff slot, excluded txs, anomalous trades, unrelated pairs and zero amounts", () => {
    const noisy = [
      ...baseTrades(),
      sameAt("50", { slot: 1000, timestamp: 10000 }), // == cutoff → ineligible
      sameAt("200", { slot: 1001, timestamp: 10001 }), // after cutoff
      oppAt("150", { slot: 1000, timestamp: 10000 }),
      sameAt("50", { slot: 999, timestamp: 9999, txHash: "attackerFront" }), // excluded tx
      sameAt("50", { slot: 999, timestamp: 9999, anomalous: true }),
      pt({ slot: 999, timestamp: 9999, fromToken: SOL, toToken: USDT, fromAmount: "1", toAmount: "50" }), // unrelated pair
      pt({ slot: 999, timestamp: 9999, fromToken: SOL, toToken: USDC, fromAmount: "0", toAmount: "50" }), // degenerate
    ];
    const r = computeReference({ leg: userLeg, poolTrades: noisy, cutoffSlot: 1000, excludeTx: new Set(["userTx", "attackerFront"]) });
    const b = baseRef();
    expect(r.rate).toBe(b.rate);
    expect(r.bandBps).toBe(b.bandBps);
    expect(r.ageSlots).toBe(1);
    expect(r.tradesPrior60s).toBe(7); // none of the noise counts
  });

  it("an earlier cutoff (front-run slot) moves the reference back in time", () => {
    // cutoff 998: only slots ≤ 997 usable → same {99.8, 99.7, 99.9}, opp {100.1 @996}
    // mid = √(99.8 × 100.1) = √9989.98 = 99.94988744 ; newest used = 997 → ageSlots 3, ageSeconds 3
    const r = computeReference({ leg: userLeg, poolTrades: baseTrades(), cutoffSlot: 998, excludeTx: new Set() });
    expect(r.method).toBe("two-sided-mid");
    expect(Number(r.rate)).toBeCloseTo(Math.sqrt(99.8 * 100.1), 9);
    expect(r.ageSlots).toBe(3);
    expect(r.ageSeconds).toBe(3);
  });

  it("only uses trades within clusterSlots of the newest eligible trade", () => {
    const C = REF_PARAMS.clusterSlots;
    // newest = same 100 @990. Opp one slot beyond the cluster → one-sided.
    const out = computeReference({
      leg: userLeg,
      poolTrades: [sameAt("100", { slot: 990, timestamp: 9990 }), oppAt("101", { slot: 989 - C, timestamp: 9969 }), sameAt("100", { slot: 980, timestamp: 9980 })],
      cutoffSlot: 1000,
      excludeTx: new Set(),
    });
    expect(out.method).toBe("one-sided-same");
    expect(out.rate).toBe("100.000000000000");
    // ageSlots 10 → staleness √(10 − volFree) × 2σ_default(major) in quadrature with the 50 bps floor
    const stale = 2 * REF_PARAMS.defaultSigmaPerSqrtSlotMajor * Math.sqrt(10 - REF_PARAMS.volFreeSlots) * 10_000;
    expect(out.bandBps).toBeCloseTo(Math.sqrt(50 ** 2 + stale ** 2), 0);
    expect(out.ageSlots).toBe(10);
    expect(out.ageSeconds).toBe(10);
    expect(out.tradesPrior60s).toBe(3); // all within 60 s (9969 ≥ 9940)

    // Opp exactly clusterSlots older → in cluster → two-sided √(100 × 101) = 100.498756211…
    // half-spread = 0.5 / 100.498756 = 49.75 bps; age 10 slots adds default-σ staleness in quadrature
    const inside = computeReference({
      leg: userLeg,
      poolTrades: [sameAt("100", { slot: 990, timestamp: 9990 }), oppAt("101", { slot: 990 - C, timestamp: 9970 })],
      cutoffSlot: 1000,
      excludeTx: new Set(),
    });
    expect(inside.method).toBe("two-sided-mid");
    expect(Number(inside.rate)).toBeCloseTo(100.498756211209, 9);
    expect(inside.bandBps).toBeCloseTo(Math.sqrt(49.75 ** 2 + stale ** 2), 0);
  });
});

describe("computeReference — one-sided and none", () => {
  it("one-sided opposite: median rate, band = max(50, dispersion)", () => {
    // opp rates 100, 102, 104 → median 102; dispersion = (104 − 100)/2/102 = 0.0196078 → 196.1 bps
    const r = computeReference({
      leg: userLeg,
      poolTrades: [oppAt("100", { slot: 999 }), oppAt("102", { slot: 998 }), oppAt("104", { slot: 997 })],
      cutoffSlot: 1000,
      excludeTx: new Set(),
    });
    expect(r.method).toBe("one-sided-opposite");
    expect(Number(r.rate)).toBe(102);
    expect(r.bandBps).toBe(196.1);
  });

  it("one-sided band is never below 50 bps and even-count median averages the middle two", () => {
    // same 99.8, 99.6 → median 99.7; dispersion 0.1/99.7 = 10.03 bps < 50 → band 50
    const r = computeReference({
      leg: userLeg,
      poolTrades: [sameAt("99.8", { slot: 999 }), sameAt("99.6", { slot: 998 })],
      cutoffSlot: 1000,
      excludeTx: new Set(),
    });
    expect(r.method).toBe("one-sided-same");
    expect(Number(r.rate)).toBe(99.7);
    expect(r.bandBps).toBe(50);
  });

  it("no eligible trades → method none", () => {
    const r = computeReference({ leg: userLeg, poolTrades: [sameAt("100", { slot: 1000 })], cutoffSlot: 1000, excludeTx: new Set() });
    expect(r).toEqual({ method: "none", rate: null, ageSlots: null, ageSeconds: null, tradesPrior60s: 0, bandBps: null, evidence: [], cutoffSlot: 1000 });
  });

  it("tradesPrior60s counts eligible trades with ts ≥ fill ts − 60 only", () => {
    const r = computeReference({
      leg: userLeg, // ts 10 000 → window starts at 9 940
      poolTrades: [
        sameAt("100", { slot: 999, timestamp: 9940 }), // counted (boundary)
        sameAt("100", { slot: 998, timestamp: 9939 }), // not counted
        sameAt("100", { slot: 997, timestamp: 9990, anomalous: true }), // ineligible
      ],
      cutoffSlot: 1000,
      excludeTx: new Set(),
    });
    expect(r.tradesPrior60s).toBe(1);
  });

  it("ageSeconds is clamped at 0 when the reference trade's timestamp is after the fill (1 s clock granularity)", () => {
    const r = computeReference({ leg: userLeg, poolTrades: [sameAt("100", { slot: 999, timestamp: 10_005 })], cutoffSlot: 1000, excludeTx: new Set() });
    expect(r.ageSeconds).toBe(0);
    expect(r.ageSlots).toBe(1);
  });
});

describe("costLeg", () => {
  it("SOL→USDC fill worse than mid: costBps, costInputUnits, costUsd, bandUsd", () => {
    // realised = 997/10 = 99.7; ref = 99.9997999998
    // costBps = (1 − 99.7/99.9998)·1e4 = (1 − 0.997001994004)·1e4 = 29.98005996 → 29.98
    // costIn  = 10 − 997/99.9998 = 10 − 9.97001994004 = 0.02998005996 SOL
    // costUsd = 0.02998005996 × $100 = $2.998005996 ; bandUsd = $1000 × 20/1e4 = $2
    const c = costLeg(userLeg, baseRef());
    expect(c.realisedRate).toBe("99.7000000000");
    expect(c.costBps).toBe(29.98);
    expect(Number(c.costInputUnits)).toBeCloseTo(0.02998005996, 10);
    expect(c.costUsd!).toBeCloseTo(2.998005996, 8);
    expect(c.bandUsd!).toBeCloseTo(2, 10);
  });

  it("price improvement gives a negative cost", () => {
    // received 1001 → realised 100.1; costBps = (1 − 100.1/99.9998)·1e4 = −10.02002 → −10.02
    // costIn = 10 − 1001/99.9998 = 10 − 10.01002002 = −0.01002002 ; costUsd = −1.002002
    const c = costLeg(leg({ fromAmount: "10", toAmount: "1001" }), baseRef());
    expect(c.costBps).toBe(-10.02);
    expect(Number(c.costInputUnits)).toBeCloseTo(-0.01002002, 8);
    expect(c.costUsd!).toBeCloseTo(-1.002002, 6);
  });

  it("falls back to the output token's USD price when the input USD is missing", () => {
    // ref 100 exactly; 10 SOL → 990 USDC; costOut = 10×100 − 990 = 10 USDC × $1 = $10; notional = 1000 → bandUsd = 1000 × 20/1e4 = 2
    const c = costLeg(leg({ fromAmount: "10", toAmount: "990", fromUsd: null, toUsd: 1 }), ref({ rate: "100", bandBps: 20 }));
    expect(c.costBps).toBe(100);
    expect(c.costUsd).toBeCloseTo(10, 10);
    expect(c.bandUsd).toBeCloseTo(2, 10);
  });

  it("no reference → null costs; no USD → costUsd null but bps kept", () => {
    const none = costLeg(userLeg, ref({ method: "none", rate: null, bandBps: null }));
    expect(none.costBps).toBeNull();
    expect(none.costUsd).toBeNull();
    expect(none.costInputUnits).toBeNull();
    const noUsd = costLeg(leg({ fromUsd: null, toUsd: null, toAmount: "990" }), ref({ rate: "100" }));
    expect(noUsd.costBps).toBe(100);
    expect(noUsd.costUsd).toBeNull();
    expect(noUsd.bandUsd).toBeNull();
  });
});

describe("tiny-rate memecoin precision", () => {
  it("PUMP→SOL at ~1e-9 SOL/PUMP: exact mid, cost and USD", () => {
    // same: 1e6 PUMP → 0.0008 SOL → 8e-10 ; opp: 0.00125 SOL → 1e6 PUMP → 1.25e-9 (user direction)
    // mid = √(8e-10 × 1.25e-9) = √1e-18 = 1e-9 ; half-spread = (1.25e-9 − 8e-10)/2/1e-9 = 0.225 → 2250 bps
    // user 1e6 PUMP → 0.00099 SOL : realised 9.9e-10 → costBps = (1 − 0.99)·1e4 = 100
    // costIn = 1e6 − 0.00099/1e-9 = 1e6 − 990 000 = 10 000 PUMP ; × $1.5e-7 = $0.0015
    const L = leg({ fromToken: PUMP, toToken: SOL, fromAmount: "1000000", toAmount: "0.00099", fromUsd: 1.5e-7, toUsd: 150 });
    const r = computeReference({
      leg: L,
      poolTrades: [
        pt({ fromToken: PUMP, toToken: SOL, fromAmount: "1000000", toAmount: "0.0008", slot: 999 }),
        pt({ fromToken: SOL, toToken: PUMP, fromAmount: "0.00125", toAmount: "1000000", slot: 998 }),
      ],
      cutoffSlot: 1000,
      excludeTx: new Set(),
    });
    expect(r.method).toBe("two-sided-mid");
    expect(Number(r.rate) / 1e-9).toBeCloseTo(1, 12);
    expect(r.bandBps).toBe(2250);
    const c = costLeg(L, r);
    expect(c.costBps).toBe(100);
    expect(Number(c.costInputUnits)).toBeCloseTo(10_000, 4);
    expect(c.costUsd!).toBeCloseTo(0.0015, 12);
  });

  it("geometric mid keeps 1e-12 relative precision for close-but-unequal tiny sides", () => {
    // √(9.99e-10 × 1.001e-9) = 1e-9 × √0.999999 = 9.999995e-10 (to 1e-13 relative)
    const L = leg({ fromToken: PUMP, toToken: SOL, fromAmount: "1000000", toAmount: "0.001" });
    const r = computeReference({
      leg: L,
      poolTrades: [
        pt({ fromToken: PUMP, toToken: SOL, fromAmount: "1000000", toAmount: "0.000999", slot: 999 }),
        pt({ fromToken: SOL, toToken: PUMP, fromAmount: "0.001001", toAmount: "1000000", slot: 999 }),
      ],
      cutoffSlot: 1000,
      excludeTx: new Set(),
    });
    expect(Number(r.rate) / 9.999995e-10 - 1).toBeCloseTo(0, 12);
  });

  it("[numerical] ~1e-15 rates keep costBps accurate to 0.01 bps (big.js DP=20 truncation)", () => {
    // ref trade: 1e12 TOKEN → 0.001234567 SOL → rate 1.234567e-15
    // user:      1e12 TOKEN → 0.001222221 SOL → realised 1.222221e-15
    // true costBps = (1 − 1.222221/1.234567)·1e4 = (0.012346/1.234567)·1e4 = 100.00267 → 100.00
    const L = leg({ fromToken: PUMP, toToken: SOL, fromAmount: "1000000000000", toAmount: "0.001222221", fromUsd: null, toUsd: 150 });
    const r = computeReference({
      leg: L,
      poolTrades: [pt({ fromToken: PUMP, toToken: SOL, fromAmount: "1000000000000", toAmount: "0.001234567", slot: 999 })],
      cutoffSlot: 1000,
      excludeTx: new Set(),
    });
    expect(Number(r.rate) / 1.234567e-15 - 1).toBeCloseTo(0, 9);
    expect(costLeg(L, r).costBps).toBeCloseTo(100.0027, 2);
  });

  it("[numerical] sub-1e-20 rates neither collapse to a zero reference nor throw in costLeg", () => {
    // 1e22 TOKEN → 1 SOL: rate 1e-22; big.js div at DP=20 rounds this to 0.
    const L = leg({ fromToken: PUMP, toToken: SOL, fromAmount: "10000000000000000000000", toAmount: "0.99" });
    const r = computeReference({
      leg: L,
      poolTrades: [pt({ fromToken: PUMP, toToken: SOL, fromAmount: "10000000000000000000000", toAmount: "1", slot: 999 })],
      cutoffSlot: 1000,
      excludeTx: new Set(),
    });
    expect(r.rate === null || Number(r.rate) > 0).toBe(true);
    expect(() => costLeg(L, r)).not.toThrow();
  });
});

describe("rateInDirection", () => {
  it("same / opposite / unrelated / degenerate / unparsable", () => {
    const s = rateInDirection(sameAt("99.5"), SOL, USDC)!;
    expect(s.side).toBe("same");
    expect(s.rate.toNumber()).toBe(99.5);
    const o = rateInDirection(oppAt("100.5"), SOL, USDC)!;
    expect(o.side).toBe("opposite");
    expect(o.rate.toNumber()).toBe(100.5);
    expect(rateInDirection(pt({ fromToken: SOL, toToken: USDT }), SOL, USDC)).toBeNull();
    expect(rateInDirection(pt({ fromAmount: "0" }), SOL, USDC)).toBeNull();
    expect(rateInDirection(pt({ toAmount: "-1" }), SOL, USDC)).toBeNull();
    expect(rateInDirection(pt({ fromAmount: "abc" }), SOL, USDC)).toBeNull();
  });

  it("property: rate(A→B) × rate(B→A) = 1 and sides swap", () => {
    const amounts: [string, string][] = [["1", "100"], ["3", "7"], ["1000000", "0.000999"], ["0.123456789", "98765.4321"]];
    for (const [fa, ta] of amounts) {
      const t = pt({ fromToken: SOL, toToken: USDC, fromAmount: fa, toAmount: ta });
      const ab = rateInDirection(t, SOL, USDC)!;
      const ba = rateInDirection(t, USDC, SOL)!;
      expect(ab.side).toBe("same");
      expect(ba.side).toBe("opposite");
      expect(ab.rate.times(ba.rate).toNumber()).toBeCloseTo(1, 12);
    }
  });
});

describe("property checks on costLeg / computeReference", () => {
  it("costBps sign symmetry: realised = ref·(1∓e) → cost = ±e·1e4", () => {
    for (const e of ["0.0001", "0.001", "0.01", "0.05", "0.2"]) {
      const worse = new Big(1000).times(new Big(1).minus(e)).toString();
      const better = new Big(1000).times(new Big(1).plus(e)).toString();
      const r = ref({ rate: "100" });
      const cw = costLeg(leg({ fromAmount: "10", toAmount: worse }), r);
      const cb = costLeg(leg({ fromAmount: "10", toAmount: better }), r);
      expect(cw.costBps).toBeCloseTo(Number(e) * 1e4, 6);
      expect(cb.costBps).toBeCloseTo(-Number(e) * 1e4, 6);
      // costIn = 10 − to/100 = ±10e
      expect(Number(cw.costInputUnits)).toBeCloseTo(10 * Number(e), 10);
      expect(Number(cb.costInputUnits)).toBeCloseTo(-10 * Number(e), 10);
    }
  });

  it("scaling every amount (pool trades and user) by k leaves the reference rate and costBps unchanged", () => {
    const base = costLeg(userLeg, baseRef()).costBps;
    for (const k of ["0.000001", "0.001", "7", "1000000"]) {
      const scale = (t: PoolTrade): PoolTrade => ({ ...t, fromAmount: new Big(t.fromAmount).times(k).toString(), toAmount: new Big(t.toAmount).times(k).toString() });
      const L = leg({ fromAmount: new Big("10").times(k).toString(), toAmount: new Big("997").times(k).toString() });
      const r = computeReference({ leg: L, poolTrades: baseTrades().map(scale), cutoffSlot: 1000, excludeTx: new Set() });
      expect(Number(r.rate)).toBeCloseTo(MID, 9);
      expect(costLeg(L, r).costBps).toBe(base);
    }
  });
});

describe("buildCrossCheck", () => {
  it("checkToken = fromToken: implied = ref × toUsd; agrees within max(100, 2×band)", () => {
    // ref 100 USDC/SOL × $1 = $100 implied SOL; candle $101 → diff = (100/101 − 1)·1e4 = −99.0099 → −99.0 ; tol = max(100, 40) → agrees
    const L = leg({ fromUsd: 100, toUsd: 1 });
    const c = buildCrossCheck({ leg: L, reference: ref({ rate: "100", bandBps: 20 }), checkToken: SOL, candle: { pool: "p2", dex: "orca", start: 9990, closeUsd: 101 } })!;
    expect(c.impliedUsd).toBe(100);
    expect(c.diffBps).toBe(-99);
    expect(c.agrees).toBe(true);
    // candle $98 → diff = (100/98 − 1)·1e4 = 204.08 → disagrees at tol 100 …
    const d = buildCrossCheck({ leg: L, reference: ref({ rate: "100", bandBps: 20 }), checkToken: SOL, candle: { pool: "p2", dex: null, start: 0, closeUsd: 98 } })!;
    expect(d.diffBps).toBe(204.1);
    expect(d.agrees).toBe(false);
    // … but agrees when band is 110 (tol = 220)
    const e = buildCrossCheck({ leg: L, reference: ref({ rate: "100", bandBps: 110 }), checkToken: SOL, candle: { pool: "p2", dex: null, start: 0, closeUsd: 98 } })!;
    expect(e.agrees).toBe(true);
  });

  it("checkToken = toToken: implied = fromUsd / ref", () => {
    // PUMP→SOL, ref 1e-9 SOL/PUMP, PUMP $1.5e-7 → SOL = 1.5e-7 / 1e-9 = $150
    const L = leg({ fromToken: PUMP, toToken: SOL, fromUsd: 1.5e-7, toUsd: 150 });
    const c = buildCrossCheck({ leg: L, reference: ref({ rate: "1e-9" }), checkToken: SOL, candle: { pool: "p", dex: null, start: 0, closeUsd: 150 } })!;
    expect(c.impliedUsd).toBeCloseTo(150, 9);
    expect(c.diffBps).toBeCloseTo(0, 6);
    expect(c.agrees).toBe(true);
  });

  it("returns null without a rate, a positive candle, a matching token or a USD price", () => {
    const L = leg();
    const candle = { pool: "p", dex: null, start: 0, closeUsd: 100 };
    expect(buildCrossCheck({ leg: L, reference: ref({ rate: null }), checkToken: SOL, candle })).toBeNull();
    expect(buildCrossCheck({ leg: L, reference: ref(), checkToken: SOL, candle: { ...candle, closeUsd: 0 } })).toBeNull();
    expect(buildCrossCheck({ leg: L, reference: ref(), checkToken: USDT, candle })).toBeNull();
    expect(buildCrossCheck({ leg: leg({ toUsd: null }), reference: ref(), checkToken: SOL, candle })).toBeNull();
  });
});

describe("gradeLeg", () => {
  const major = leg({ fromToken: SOL, toToken: USDC });
  const longTail = leg({ fromToken: PUMP, toToken: SOL });
  const agree: CrossCheck = { pool: "p", token: "t", realisedUsd: null, dex: null, candleStart: 0, candleCloseUsd: 1, impliedUsd: 1, diffBps: 10, agrees: true };
  const disagree: CrossCheck = { ...agree, diffBps: -250.4, agrees: false };

  it("HIGH happy path (with and without an independent pool)", () => {
    const g = gradeLeg(major, ref(), agree, true);
    expect(g.confidence).toBe("high");
    expect(g.reasons).toHaveLength(1);
    expect(gradeLeg(major, ref(), null, true).confidence).toBe("high");
  });

  it("LOW reasons, in precedence order", () => {
    expect(gradeLeg(major, ref(), agree, false)).toEqual({ confidence: "low", reasons: ["Pool trades around the fill could not be loaded"] });
    expect(gradeLeg(leg({ anomalous: true }), ref(), agree, true).reasons[0]).toMatch(/anomalous/);
    expect(gradeLeg(major, ref({ method: "none", rate: null, ageSeconds: null }), null, true).reasons[0]).toMatch(/no reference price/);
    const stale = gradeLeg(major, ref({ ageSeconds: 61 }), agree, true);
    expect(stale.confidence).toBe("low");
    expect(stale.reasons[0]).toMatch(/61s old/);
    // exactly 60 s is still usable
    expect(gradeLeg(major, ref({ ageSeconds: 60 }), agree, true).confidence).toBe("high");
  });

  it("MEDIUM: one-sided reference", () => {
    const g = gradeLeg(major, ref({ method: "one-sided-same", bandBps: 50 }), agree, true);
    expect(g.confidence).toBe("medium");
    expect(g.reasons).toHaveLength(1);
    expect(g.reasons[0]).toMatch(/one side/i);
  });

  it("MEDIUM: stale in slots — ~2 s for majors, ~8 s for long-tail", () => {
    const M = REF_PARAMS.highMaxAgeSlotsMajor;
    const L = REF_PARAMS.highMaxAgeSlotsLongTail;
    expect(gradeLeg(major, ref({ ageSlots: M }), agree, true).confidence).toBe("high");
    expect(gradeLeg(major, ref({ ageSlots: M + 1 }), agree, true).confidence).toBe("medium");
    expect(gradeLeg(longTail, ref({ ageSlots: M + 1 }), agree, true).confidence).toBe("high");
    expect(gradeLeg(longTail, ref({ ageSlots: L }), agree, true).confidence).toBe("high");
    const g = gradeLeg(longTail, ref({ ageSlots: L + 1 }), agree, true);
    expect(g.confidence).toBe("medium");
    expect(g.reasons[0]).toMatch(new RegExp(`${L + 1} slots old.*≤ ${L}`));
  });

  it("MEDIUM: fewer than 3 trades in the prior minute", () => {
    expect(gradeLeg(major, ref({ tradesPrior60s: 3 }), agree, true).confidence).toBe("high");
    const g = gradeLeg(major, ref({ tradesPrior60s: 2 }), agree, true);
    expect(g.confidence).toBe("medium");
    expect(g.reasons[0]).toMatch(/Only 2 trade/);
  });

  it("MEDIUM: band wider than 150 bps", () => {
    expect(gradeLeg(major, ref({ bandBps: 150 }), agree, true).confidence).toBe("high");
    expect(gradeLeg(major, ref({ bandBps: 150.1 }), agree, true).confidence).toBe("medium");
  });

  it("MEDIUM: cross-check disagreement; multiple reasons accumulate", () => {
    const g = gradeLeg(major, ref(), disagree, true);
    expect(g.confidence).toBe("medium");
    expect(g.reasons[0]).toMatch(/differs by 250 bps/);
    const many = gradeLeg(major, ref({ ageSlots: 99, tradesPrior60s: 1, bandBps: 300 }), disagree, true);
    expect(many.confidence).toBe("medium");
    expect(many.reasons).toHaveLength(4);
    const one = gradeLeg(major, ref({ method: "one-sided-opposite", ageSlots: 99, tradesPrior60s: 3, bandBps: 300 }), disagree, true);
    expect(one.reasons).toHaveLength(4);
  });

  it("end-to-end: base scenario grades HIGH for a major pair", () => {
    expect(gradeLeg(userLeg, baseRef(), null, true).confidence).toBe("high");
  });

  it("USDT/USDC counts as a major pair", () => {
    expect(gradeLeg(leg({ fromToken: USDT, toToken: USDC }), ref({ ageSlots: REF_PARAMS.highMaxAgeSlotsMajor + 1 }), null, true).confidence).toBe("medium");
  });

  void OTHER;
});

describe("reference uncertainty — staleness, long-tail floor, max band", () => {
  it("long-tail one-sided references get a 150 bps floor (majors keep 50)", () => {
    const lt = leg({ fromToken: SOL, toToken: PUMP, fromAmount: "1", toAmount: "1000" });
    const trades = [
      pt({ fromToken: SOL, toToken: PUMP, fromAmount: "1", toAmount: "1000", slot: 999, timestamp: 9999 }),
      pt({ fromToken: SOL, toToken: PUMP, fromAmount: "1", toAmount: "1000", slot: 998, timestamp: 9998 }),
    ];
    const r = computeReference({ leg: lt, poolTrades: trades, cutoffSlot: 1000, excludeTx: new Set(["userTx"]) });
    expect(r.method).toBe("one-sided-same");
    expect(r.bandBps).toBe(REF_PARAMS.oneSidedMinBandBpsLongTail);
  });

  it("a stale reference in a volatile pool widens the band by 2σ√(age − free slots), in quadrature", () => {
    // Same-side prints alternate 100 / 101 one slot apart: |Δln| ≈ 99.5 bps per √slot → σ ≈ 1.4826 × 99.5 bps.
    const trades = [960, 961, 962, 963, 964].map((slot, k) =>
      sameAt(k % 2 ? "101" : "100", { slot, timestamp: 10_000 - (1000 - slot) * 0.4 }),
    );
    const fresh = computeReference({ leg: leg({ slot: 965 }), poolTrades: trades, cutoffSlot: 965, excludeTx: new Set(["userTx"]) });
    const stale = computeReference({ leg: leg({ slot: 975 }), poolTrades: trades, cutoffSlot: 975, excludeTx: new Set(["userTx"]) });
    // σ ≈ 1.4826 × 99.5 bps ≈ 147.5 bps/√slot; √(11 − volFree) slots of drift at 2σ
    expect(fresh.ageSlots).toBe(1);
    expect(stale.ageSlots).toBe(11);
    expect(fresh.bandBps!).toBeLessThan(100);
    expect(stale.bandBps!).toBeGreaterThan(2 * 147 * Math.sqrt(11 - REF_PARAMS.volFreeSlots) - 1);
    expect(gradeLeg(leg({ slot: 975 }), stale, null, true).confidence).toBe("low");
  });

  it("one outlier print does not inflate σ (robust estimate)", () => {
    const r = baseRef(); // base scenario contains a 90 print 10% away from the rest
    expect(r.bandBps).toBe(20);
  });

  it("LOW when the band exceeds the max, even with a two-sided reference", () => {
    const g = gradeLeg(leg(), ref({ bandBps: REF_PARAMS.maxBandBps + 1 }), null, true);
    expect(g.confidence).toBe("low");
    expect(g.reasons[0]).toMatch(/too uncertain/);
    expect(gradeLeg(leg(), ref({ bandBps: REF_PARAMS.maxBandBps }), null, true).confidence).not.toBe("low");
  });
});

describe("reference robustness", () => {
  it("drops a stray print per side before picking the newest trades", () => {
    // same side: 100, 100.1, 99.9 and a stray 84 (newest). Without the filter the stray would be used.
    const trades = [
      sameAt("84", { slot: 999, timestamp: 9999 }),
      sameAt("100", { slot: 998, timestamp: 9998 }),
      sameAt("100.1", { slot: 997, timestamp: 9997 }),
      sameAt("99.9", { slot: 996, timestamp: 9996 }),
      oppAt("100.2", { slot: 999, timestamp: 9999 }),
      oppAt("100.3", { slot: 998, timestamp: 9998 }),
      oppAt("100.1", { slot: 997, timestamp: 9997 }),
    ];
    const r = computeReference({ leg: userLeg, poolTrades: trades, cutoffSlot: 1000, excludeTx: new Set() });
    expect(r.evidence.some((e) => e.rate.startsWith("84"))).toBe(false);
    expect(r.bandBps!).toBeLessThan(30);
    expect(gradeLeg(userLeg, r, null, true).confidence).toBe("high");
  });

  it("thin one-sided references (< 3 trades in the prior minute) are LOW", () => {
    const g = gradeLeg(leg(), ref({ method: "one-sided-same", tradesPrior60s: 2, bandBps: 150 }), null, true);
    expect(g.confidence).toBe("low");
    expect(g.reasons[0]).toMatch(/too thin/);
    expect(gradeLeg(leg(), ref({ method: "one-sided-same", tradesPrior60s: 3, bandBps: 150 }), null, true).confidence).toBe("medium");
  });

  it("with too few prints to estimate σ, a stale long-tail print gets the default σ, not zero", () => {
    // one $0.11 print 165 slots before the fill (the 2SkqRH case)
    const lt = leg({ fromToken: SOL, toToken: PUMP, fromAmount: "1", toAmount: "1000", slot: 1165 });
    const r = computeReference({
      leg: lt,
      poolTrades: [pt({ fromToken: SOL, toToken: PUMP, fromAmount: "1", toAmount: "1000", slot: 1000, timestamp: 9_990 })],
      cutoffSlot: 1165,
      excludeTx: new Set(),
    });
    const expected = 2 * REF_PARAMS.defaultSigmaPerSqrtSlotLongTail * Math.sqrt(165 - REF_PARAMS.volFreeSlots) * 10_000;
    expect(r.bandBps!).toBeGreaterThanOrEqual(Math.round(expected));
    expect(gradeLeg(lt, r, null, true).confidence).toBe("low");
  });
});
