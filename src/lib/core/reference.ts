import Big from "./big";
import type { Confidence, CrossCheck, Leg, LegAnalysis, LegReference, PoolTrade, ReferenceEvidenceTrade } from "./types";

/**
 * Pre-trade reference price for one hop (pool-native, no USD involved).
 *
 * The benchmark is the price in the SAME pool just before the user's trade,
 * read from other people's trades in strictly earlier slots (so it can't
 * contain the user's own fill or a same-block front-run). Taking the mid of
 * recent trades on both sides removes the LP-fee "bounce" between buys and sells.
 *
 * Rates are always expressed in the user's direction: toToken received per fromToken spent.
 */

/**
 * Mainnet slot length. Measured with getBlockTime over 1000-slot spans on 2026-12-06: 0.213 s
 * (slots are no longer the classic 400 ms). Time windows are defined in seconds and converted.
 */
export const SLOT_SECONDS = 0.213;
const slots = (seconds: number) => Math.round(seconds / SLOT_SECONDS);

export const REF_PARAMS = {
  /** Only trades within this many slots (~8 s) of the newest eligible trade are used. */
  clusterSlots: slots(8),
  /** Up to this many most-recent trades per side feed the median. */
  perSide: 3,
  /** Older than this (seconds) → no usable reference (LOW, excluded). */
  maxAgeSeconds: 60,
  /** HIGH needs the newest reference trade within ~2 s (majors) or ~8 s (long tail). */
  highMaxAgeSlotsMajor: slots(2),
  highMaxAgeSlotsLongTail: slots(8),
  /** HIGH needs at least this many trades in the minute before the fill. */
  highMinTradesPrior60s: 3,
  /** HIGH needs the reference's own uncertainty below this. */
  highMaxBandBps: 150,
  /** Minimum band when only one side traded recently: the pool fee may or may not be inside it.
   *  Long-tail AMMs charge 0.25–1.25%, majors ~0.01–0.3%. */
  oneSidedMinBandBps: 50,
  oneSidedMinBandBpsLongTail: 150,
  /** Volatility term: band += volZ × σ_slot × √ageSlots (σ estimated from the pool's own prior trades). */
  volZ: 2,
  /** Minimum consecutive same-side price changes needed to estimate σ. */
  volMinSamples: 3,
  /** References this fresh (≤ ~0.8 s) are treated as current: their noise is already in the dispersion term. */
  volFreeSlots: slots(0.8),
  /** σ (per √slot) to assume when the pool has too few prior trades to estimate it. Deliberately
   *  conservative: ~1 bp/√s for majors, ~65 bp/√s for long-tail tokens. */
  defaultSigmaPerSqrtSlotMajor: 0.0002,
  defaultSigmaPerSqrtSlotLongTail: 0.003,
  /** Prints further than max(this, outlierMadK × MAD) from their side's median are dropped. */
  outlierMinBps: 100,
  outlierMadK: 5,
  /** One-sided references need at least this many trades in the prior minute to be usable at all. */
  oneSidedMinTradesPrior60s: 3,
  /** References more uncertain than this are excluded: the number would be noise. */
  maxBandBps: 500,
  /** Cross-check disagreement tolerance: max(this, 2 × band). */
  crossCheckMinToleranceBps: 100,
} as const;

/** Tokens treated as "major" quote assets on Solana. */
export const ANCHORS = new Set([
  "So11111111111111111111111111111111111111112", // wSOL
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
]);
export const STABLES = new Set([
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
]);

export const isMajorPair = (a: string, b: string) => ANCHORS.has(a) && ANCHORS.has(b);

function median(xs: Big[]): Big {
  const s = [...xs].sort((a, b) => a.cmp(b));
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : s[m - 1].plus(s[m]).div(2);
}

const bps = (x: Big) => Number(x.times(10_000));

/** Rate implied by a pool trade, in the user's direction (to per from). Null if unrelated/degenerate. */
export function rateInDirection(t: PoolTrade, from: string, to: string): { side: "same" | "opposite"; rate: Big } | null {
  try {
    const fa = new Big(t.fromAmount);
    const ta = new Big(t.toAmount);
    if (fa.lte(0) || ta.lte(0)) return null;
    let r: { side: "same" | "opposite"; rate: Big } | null = null;
    if (t.fromToken === from && t.toToken === to) r = { side: "same", rate: ta.div(fa) };
    else if (t.fromToken === to && t.toToken === from) r = { side: "opposite", rate: fa.div(ta) };
    return r && r.rate.gt(0) ? r : null;
  } catch {
    return null;
  }
}

export interface ReferenceInput {
  leg: Leg;
  poolTrades: PoolTrade[];
  /** Exclusive upper bound on slots; min(user slot, detected front-run slot). */
  cutoffSlot: number;
  /** Transactions never to use as reference (user's own, attacker's). */
  excludeTx: Set<string>;
}

export function computeReference({ leg, poolTrades, cutoffSlot, excludeTx }: ReferenceInput): LegReference {
  const eligible: { t: PoolTrade; side: "same" | "opposite"; rate: Big }[] = [];
  for (const t of poolTrades) {
    if (t.slot >= cutoffSlot || excludeTx.has(t.txHash) || t.anomalous) continue;
    const r = rateInDirection(t, leg.fromToken, leg.toToken);
    if (r) eligible.push({ t, ...r });
  }
  const tradesPrior60s = eligible.filter((e) => e.t.timestamp >= leg.timestamp - 60).length;

  const none: LegReference = {
    method: "none",
    rate: null,
    ageSlots: null,
    ageSeconds: null,
    tradesPrior60s,
    bandBps: null,
    evidence: [],
    cutoffSlot,
  };
  if (eligible.length === 0) return none;

  // Newest first by slot, then by timestamp as a tiebreak.
  eligible.sort((a, b) => b.t.slot - a.t.slot || b.t.timestamp - a.t.timestamp);
  const newestSlot = eligible[0].t.slot;
  const cluster = eligible.filter((e) => e.t.slot >= newestSlot - REF_PARAMS.clusterSlots);
  // Drop stray prints (bad fills, mispriced dust) per side before picking the newest few, so one
  // outlier can neither move the median nor inflate the band.
  const robust = (side: "same" | "opposite") => {
    const xs = cluster.filter((e) => e.side === side);
    if (xs.length < 3) return xs;
    const m = median(xs.map((e) => e.rate));
    const dev = xs.map((e) => Math.abs(bps(e.rate.div(m).minus(1))));
    const mad = [...dev].sort((a, b) => a - b)[dev.length >> 1];
    const limit = Math.max(REF_PARAMS.outlierMinBps, REF_PARAMS.outlierMadK * mad);
    return xs.filter((_, k) => dev[k] <= limit);
  };
  const same = robust("same").slice(0, REF_PARAMS.perSide);
  const opp = robust("opposite").slice(0, REF_PARAMS.perSide);
  const used = [...same, ...opp];

  const dispersionBps = (xs: Big[]) => {
    if (xs.length < 2) return 0;
    const s = [...xs].sort((a, b) => a.cmp(b));
    const m = median(xs);
    return bps(s[s.length - 1].minus(s[0]).div(2).div(m));
  };

  // Realised volatility per √slot from consecutive same-side trades (each side separately, so the
  // fee bounce between buys and sells doesn't count as volatility). Used to widen the band for staleness.
  const sigmaPerSqrtSlot = (() => {
    const zs: number[] = [];
    for (const side of ["same", "opposite"] as const) {
      const series = eligible.filter((e) => e.side === side && e.t.timestamp >= leg.timestamp - 60).sort((a, b) => a.t.slot - b.t.slot);
      for (let k = 1; k < series.length; k++) {
        const dSlots = Math.max(1, series[k].t.slot - series[k - 1].t.slot);
        const r = Math.log(Number(series[k].rate.div(series[k - 1].rate)));
        if (Number.isFinite(r)) zs.push(r / Math.sqrt(dSlots));
      }
    }
    if (zs.length < REF_PARAMS.volMinSamples) return null;
    // Robust σ (1.4826 × median |z|) so one outlier print doesn't blow the band up.
    const abs = zs.map(Math.abs).sort((a, b) => a - b);
    const mid = abs.length >> 1;
    const med = abs.length % 2 ? abs[mid] : (abs[mid - 1] + abs[mid]) / 2;
    return 1.4826 * med;
  })();

  let method: LegReference["method"];
  let rate: Big;
  let band: number;
  if (same.length && opp.length) {
    const ms = median(same.map((e) => e.rate));
    const mo = median(opp.map((e) => e.rate));
    // Geometric mid of the two sides, computed exactly with big.js (sqrt keeps DP precision).
    rate = ms.times(mo).sqrt();
    const halfSpread = bps(mo.minus(ms).abs().div(2).div(rate));
    band = Math.max(halfSpread, dispersionBps(same.map((e) => e.rate)), dispersionBps(opp.map((e) => e.rate)));
    method = "two-sided-mid";
  } else {
    const side = same.length ? same : opp;
    rate = median(side.map((e) => e.rate));
    const floor = isMajorPair(leg.fromToken, leg.toToken) ? REF_PARAMS.oneSidedMinBandBps : REF_PARAMS.oneSidedMinBandBpsLongTail;
    band = Math.max(floor, dispersionBps(side.map((e) => e.rate)));
    method = same.length ? "one-sided-same" : "one-sided-opposite";
  }

  const newestUsed = used.reduce((a, b) => (b.t.slot > a.t.slot ? b : a));
  const ageSlots = leg.slot - newestUsed.t.slot;
  // Staleness: the price may have moved since the newest reference trade.
  const staleSlots = Math.max(0, ageSlots - REF_PARAMS.volFreeSlots);
  // With too few prints to estimate σ, assume a conservative default rather than zero: a thin pool
  // with a stale print is exactly where the price may have moved most.
  const sigma =
    sigmaPerSqrtSlot ??
    (isMajorPair(leg.fromToken, leg.toToken) ? REF_PARAMS.defaultSigmaPerSqrtSlotMajor : REF_PARAMS.defaultSigmaPerSqrtSlotLongTail);
  const staleBps = REF_PARAMS.volZ * sigma * Math.sqrt(staleSlots) * 10_000;
  // Independent error sources add in quadrature.
  band = Math.sqrt(band * band + staleBps * staleBps);
  const evidence: ReferenceEvidenceTrade[] = used.map((e) => ({
    txHash: e.t.txHash,
    slot: e.t.slot,
    side: e.side,
    rate: e.rate.toPrecision(12),
    volumeUsd: e.t.volumeUsd,
  }));

  return {
    method,
    rate: rate.toPrecision(15),
    ageSlots,
    ageSeconds: Math.max(0, leg.timestamp - newestUsed.t.timestamp),
    tradesPrior60s,
    bandBps: Math.round(band * 10) / 10,
    evidence,
    cutoffSlot,
  };
}

/**
 * Cross-check: compare the USD price of the hop's non-stable token implied by
 * the pre-trade reference with an independent pool's 15 s candle close.
 * `otherUsd` is CoinGecko's USD price for the other token on the user's trade.
 */
export function buildCrossCheck(args: {
  leg: Leg;
  reference: LegReference;
  checkToken: string; // token whose USD price the candle gives (leg.fromToken or leg.toToken)
  candle: { pool: string; dex: string | null; start: number; closeUsd: number };
}): CrossCheck | null {
  const { leg, reference, checkToken, candle } = args;
  if (!reference.rate || !(candle.closeUsd > 0)) return null;
  const ref = Number(reference.rate);
  let implied: number | null = null;
  if (checkToken === leg.toToken && leg.fromUsd) implied = leg.fromUsd / ref;
  else if (checkToken === leg.fromToken && leg.toUsd) implied = ref * leg.toUsd;
  if (implied === null || !Number.isFinite(implied) || implied <= 0) return null;
  const diffBps = (implied / candle.closeUsd - 1) * 10_000;
  // The user's own execution price for the same token, for the chart marker.
  const realised = Number(leg.toAmount) / Number(leg.fromAmount);
  let realisedUsd: number | null = null;
  if (realised > 0) {
    if (checkToken === leg.toToken && leg.fromUsd) realisedUsd = leg.fromUsd / realised;
    else if (checkToken === leg.fromToken && leg.toUsd) realisedUsd = realised * leg.toUsd;
  }
  const tolerance = Math.max(REF_PARAMS.crossCheckMinToleranceBps, 2 * (reference.bandBps ?? 0));
  return {
    pool: candle.pool,
    token: checkToken,
    realisedUsd,
    dex: candle.dex,
    candleStart: candle.start,
    candleCloseUsd: candle.closeUsd,
    impliedUsd: implied,
    diffBps: Math.round(diffBps * 10) / 10,
    agrees: Math.abs(diffBps) <= tolerance,
  };
}

/** Grade a hop's evidence. Reasons are user-facing. */
export function gradeLeg(leg: Leg, ref: LegReference, cross: CrossCheck | null, poolDataOk: boolean): { confidence: Confidence; reasons: string[] } {
  const reasons: string[] = [];
  if (!poolDataOk) return { confidence: "low", reasons: ["Pool trades around the fill could not be loaded"] };
  if (leg.anomalous) return { confidence: "low", reasons: ["CoinGecko flagged this trade as anomalous"] };
  if (ref.method === "none" || ref.ageSeconds === null)
    return { confidence: "low", reasons: ["No other trades in this pool shortly before the fill, so there is no reference price"] };
  if (ref.ageSeconds > REF_PARAMS.maxAgeSeconds)
    return { confidence: "low", reasons: [`Newest reference trade is ${ref.ageSeconds}s old (limit ${REF_PARAMS.maxAgeSeconds}s)`] };

  if ((ref.bandBps ?? 0) > REF_PARAMS.maxBandBps)
    return {
      confidence: "low",
      reasons: [`Reference is too uncertain (±${Math.round(ref.bandBps ?? 0)} bps, limit ±${REF_PARAMS.maxBandBps}): prior prices were too dispersed or too stale`],
    };
  if (ref.method !== "two-sided-mid" && ref.tradesPrior60s < REF_PARAMS.oneSidedMinTradesPrior60s)
    return {
      confidence: "low",
      reasons: [`One-sided reference from only ${ref.tradesPrior60s} trade(s) in the prior minute: too thin to price against`],
    };
  const major = isMajorPair(leg.fromToken, leg.toToken);
  const maxSlots = major ? REF_PARAMS.highMaxAgeSlotsMajor : REF_PARAMS.highMaxAgeSlotsLongTail;
  let high = true;
  if (ref.method !== "two-sided-mid") {
    high = false;
    reasons.push("Only one side traded just before the fill, so the reference may include the pool fee");
  }
  if ((ref.ageSlots ?? Infinity) > maxSlots) {
    high = false;
    reasons.push(`Reference is ${ref.ageSlots} slots old (high confidence needs ≤ ${maxSlots})`);
  }
  if (ref.tradesPrior60s < REF_PARAMS.highMinTradesPrior60s) {
    high = false;
    reasons.push(`Only ${ref.tradesPrior60s} trade(s) in this pool in the prior minute`);
  }
  if ((ref.bandBps ?? Infinity) > REF_PARAMS.highMaxBandBps) {
    high = false;
    reasons.push(`Reference uncertainty ±${ref.bandBps} bps is wide`);
  }
  if (cross && !cross.agrees) {
    high = false;
    reasons.push(`Sanity check failed: an independent pool's candle differs by ${Math.abs(cross.diffBps).toFixed(0)} bps`);
  }
  if (high)
    reasons.push(cross ? "Two-sided pre-trade mid, fresh, and an independent pool's candle is consistent" : "Two-sided pre-trade mid and fresh");
  return { confidence: high ? "high" : "medium", reasons };
}

/**
 * Cost of one hop against its reference.
 *   realised = toAmount / fromAmount
 *   costBps  = (1 − realised / reference) × 10 000      (positive = worse than reference)
 *   costIn   = fromAmount − toAmount / reference         (in fromToken units)
 *   costUsd  = costIn × CoinGecko USD price of fromToken (display conversion only)
 */
export function costLeg(leg: Leg, ref: LegReference): Pick<LegAnalysis, "realisedRate" | "costBps" | "costInputUnits" | "costUsd"> & { bandUsd: number | null } {
  const from = new Big(leg.fromAmount);
  const to = new Big(leg.toAmount);
  const realised = from.gt(0) ? to.div(from) : new Big(0);
  if (!ref.rate || from.lte(0) || !new Big(ref.rate).gt(0)) {
    return { realisedRate: realised.toPrecision(12), costBps: null, costInputUnits: null, costUsd: null, bandUsd: null };
  }
  const r = new Big(ref.rate);
  const costBps = Number(new Big(1).minus(realised.div(r)).times(10_000));
  const costIn = from.minus(to.div(r));
  let costUsd: number | null = null;
  let notional: number | null = null;
  if (leg.fromUsd !== null) {
    costUsd = Number(costIn) * leg.fromUsd;
    notional = Number(from) * leg.fromUsd;
  } else if (leg.toUsd !== null) {
    costUsd = Number(from.times(r).minus(to)) * leg.toUsd;
    notional = Number(from.times(r)) * leg.toUsd;
  }
  const bandUsd = notional !== null && ref.bandBps !== null ? (notional * ref.bandBps) / 10_000 : null;
  return {
    realisedRate: realised.toPrecision(12),
    costBps: Math.round(costBps * 100) / 100,
    costInputUnits: costIn.toPrecision(12),
    costUsd,
    bandUsd,
  };
}
