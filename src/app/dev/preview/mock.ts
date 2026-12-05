/**
 * Deterministic mock report for the /dev/preview route. Covers every visual case:
 * high/medium/low rows, confirmed + probable + unverified sandwiches, a multi-hop
 * route, price improvement, Jupiter quote data, a reconciliation residual,
 * a fee payer that isn't the wallet, and a failed transaction.
 */
import type { Confidence, FeeAnalysis, Leg, LegAnalysis, Sandwich, Swap, SwapAnalysis, TokenMeta } from "@/lib/core/types";
import type { SwapsPayload } from "@/lib/server/report";

const WALLET = "CQwT1byuHgjKnL6vzmuNaAywKfDBVxDmFVgsQDBWxcWt";
const TO_SEC = 1_796_457_600;
const SOL_USD = 182.4;

const T = {
  SOL: "So11111111111111111111111111111111111111112",
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  BONK: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  WIF: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
  JUP: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  TAIL: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr",
} as const;

const USD: Record<string, number> = { [T.SOL]: SOL_USD, [T.USDC]: 1, [T.BONK]: 0.0000231, [T.WIF]: 1.87, [T.JUP]: 0.92, [T.TAIL]: 0.00412 };

const TOKENS: Record<string, TokenMeta> = {
  [T.SOL]: { address: T.SOL, symbol: "SOL", name: "Wrapped SOL", image: null, decimals: 9 },
  [T.USDC]: { address: T.USDC, symbol: "USDC", name: "USD Coin", image: null, decimals: 6 },
  [T.BONK]: { address: T.BONK, symbol: "BONK", name: "Bonk", image: null, decimals: 5 },
  [T.WIF]: { address: T.WIF, symbol: "WIF", name: "dogwifhat", image: null, decimals: 6 },
  [T.JUP]: { address: T.JUP, symbol: "JUP", name: "Jupiter", image: null, decimals: 6 },
  // T.TAIL intentionally has no metadata: exercises the short-address fallback.
};

function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rand = rng(42);
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const b58 = (n: number) => Array.from({ length: n }, () => B58[Math.floor(rand() * B58.length)]).join("");
const sig = () => b58(88);
const addr = () => b58(44);
const dec = (n: number, dp = 6) => n.toFixed(dp).replace(/\.?0+$/, "");

interface Scenario {
  pairs: [string, string][]; // one entry per hop
  notional: number;
  costBps: number[]; // per hop
  confidence: Confidence[]; // per hop
  sandwich?: Sandwich["tier"];
  fees?: Partial<FeeAnalysis> & { tipLamports?: number };
  feesUnavailable?: boolean;
  jupiter?: boolean;
  residual?: boolean;
  failed?: boolean;
  noCross?: boolean;
}

const DEXES = ["Raydium CLMM", "Orca Whirlpool", "Meteora DLMM", "Raydium AMM", "PumpSwap"];
const ROUTERS = ["Jupiter v6", "Jupiter v6", "OKX DEX", null];

function feeAnalysis(s: Scenario, outToken: string, outAmount: number): FeeAnalysis | null {
  if (s.feesUnavailable) {
    return {
      available: false, error: "RPC timeout", txIndex: null, failed: false, walletIsFeePayer: true, baseFeeLamports: 0, priorityFeeLamports: 0, tipLamports: 0, terminalFeeLamports: 0, tips: [], computeUnitsConsumed: null, router: null, solUsd: null, baseFeeUsd: 0, priorityFeeUsd: 0, tipUsd: 0, terminalFeeUsd: 0,
      reconciliation: { status: "unavailable", residualLamports: null, observedDeltaLamports: null, expectedDeltaLamports: null, rentDepositedLamports: 0, rentRefundedLamports: 0, otherTransfersOutLamports: 0 , otherFeesLamports: 0, otherTransfers: [], note: null},
      jupiter: null, warnings: [],
    };
  }
  const base = 5000;
  const priority = s.fees?.priorityFeeLamports ?? Math.round(20_000 + rand() * 400_000);
  const tip = s.fees?.tipLamports ?? (rand() > 0.5 ? Math.round(10_000 + rand() * 1_000_000) : 0);
  const walletIsFeePayer = s.fees?.walletIsFeePayer ?? true;
  const usd = (l: number) => (l / 1e9) * SOL_USD;
  const rentDeposited = rand() > 0.7 ? 2_039_280 : 0;
  const expected = -(walletIsFeePayer ? base + priority : 0) - tip - rentDeposited;
  const residual = s.residual ? -12_480 : 0;
  const decimals = TOKENS[outToken]?.decimals ?? 6;
  const quoted = Math.round(outAmount * 1.004 * 10 ** decimals);
  return {
    available: true,
    txIndex: Math.floor(rand() * 900),
    failed: s.failed ?? false,
    walletIsFeePayer,
    baseFeeLamports: base,
    priorityFeeLamports: priority,
    tipLamports: tip,
    terminalFeeLamports: 0,
    tips: tip ? [{ service: "Jito", kind: "jito-tip", account: "96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5", lamports: tip, source: "https://docs.jito.wtf/lowlatencytxnsend/#gettipaccounts (checked against live getTipAccounts)" }] : [],
    computeUnitsConsumed: Math.round(80_000 + rand() * 300_000),
    router: ROUTERS[Math.floor(rand() * ROUTERS.length)],
    solUsd: SOL_USD,
    baseFeeUsd: usd(base),
    priorityFeeUsd: usd(priority),
    tipUsd: usd(tip),
    terminalFeeUsd: 0,
    reconciliation: {
      status: s.residual ? "residual" : "reconciled",
      residualLamports: residual,
      observedDeltaLamports: expected + residual,
      expectedDeltaLamports: expected,
      rentDepositedLamports: rentDeposited,
      rentRefundedLamports: 0,
      otherTransfersOutLamports: 0, otherFeesLamports: 0, otherTransfers: [], note: null,
    },
    jupiter: s.jupiter
      ? { slippageBps: 300, platformFeeBps: 0, quotedOutRaw: String(quoted), receivedOutRaw: String(Math.round(outAmount * 10 ** decimals)), shortfallVsQuoteBps: 39.8 }
      : null,
    warnings: s.residual ? ["12,480 lamports left the wallet without a matching fee, tip, rent or transfer"] : [],
  };
}

function build(s: Scenario, i: number): SwapAnalysis {
  const txHash = sig();
  const timestamp = TO_SEC - Math.round(600 + i * 11_000 + rand() * 6000);
  const slot = 380_000_000 - i * 27_000 - Math.floor(rand() * 2000);
  let usdIn = s.notional;
  const legs: Leg[] = [];
  const legAnalyses: LegAnalysis[] = [];
  const bandsUsd: number[] = [];

  s.pairs.forEach(([from, to], h) => {
    const cost = s.costBps[h];
    const fromAmount = usdIn / USD[from];
    const usdOut = usdIn * (1 - cost / 10_000);
    const toAmount = usdOut / USD[to];
    const pool = addr();
    const dex = DEXES[(i + h) % DEXES.length];
    const id = `solana_${slot}_${txHash.slice(0, 8)}_${h}`;
    const conf = s.confidence[h];
    const refRate = USD[from] / USD[to];
    const realised = toAmount / fromAmount;
    const bandBps = conf === "high" ? 4 + rand() * 6 : conf === "medium" ? 12 + rand() * 20 : null;
    legs.push({
      id, txHash, slot, timestamp, ixIndex: h, pool, dex, signer: WALLET, fromToken: from, toToken: to,
      fromAmount: dec(fromAmount), toAmount: dec(toAmount), fromUsd: USD[from], toUsd: USD[to], volumeUsd: usdIn, anomalous: false,
    });
    const evidence =
      conf === "low"
        ? []
        : [
            { txHash: sig(), slot: slot - 2, side: "same" as const, rate: dec(refRate * 0.9993, 10), volumeUsd: 120 + rand() * 3000 },
            { txHash: sig(), slot: slot - 3, side: "opposite" as const, rate: dec(refRate * 1.0008, 10), volumeUsd: 80 + rand() * 1500 },
            ...(conf === "high" ? [{ txHash: sig(), slot: slot - 5, side: "same" as const, rate: dec(refRate * 0.9998, 10), volumeUsd: 300 + rand() * 900 }] : []),
          ];
    const costUsd = (usdIn * cost) / 10_000;
    if (bandBps !== null) bandsUsd.push((usdIn * bandBps) / 10_000);
    legAnalyses.push({
      legId: id,
      pool,
      dex,
      reference: {
        method: conf === "high" ? "two-sided-mid" : conf === "medium" ? "one-sided-same" : "none",
        rate: conf === "low" ? null : dec(refRate, 10),
        ageSlots: conf === "low" ? null : conf === "high" ? 2 : 41,
        ageSeconds: conf === "low" ? null : conf === "high" ? 1 : 17,
        tradesPrior60s: conf === "high" ? 34 : conf === "medium" ? 6 : 0,
        bandBps: bandBps === null ? null : Math.round(bandBps * 10) / 10,
        evidence,
        cutoffSlot: slot,
      },
      realisedRate: dec(realised, 10),
      costBps: conf === "low" ? null : cost,
      costInputUnits: conf === "low" ? null : dec((fromAmount * cost) / 10_000),
      costUsd: conf === "low" ? null : costUsd,
      crossCheck:
        s.noCross || conf === "low"
          ? null
          : {
              pool: addr(),
              token: from === T.SOL || from === T.USDC ? to : from,
              realisedUsd: null,
              dex: "Orca Whirlpool",
              candleStart: timestamp - (timestamp % 15),
              candleCloseUsd: USD[from === T.SOL || from === T.USDC ? to : from] * 1.0004,
              impliedUsd: USD[from === T.SOL || from === T.USDC ? to : from],
              diffBps: conf === "high" ? 4 : 61,
              agrees: conf === "high",
            },
      confidence: conf,
      reasons:
        conf === "high"
          ? ["Two-sided pre-trade mid, fresh and confirmed by an independent pool"]
          : conf === "medium"
            ? ["Only one side traded just before the fill, so the reference may include the pool fee", "Reference is 41 slots old (high confidence needs ≤ 20)"]
            : ["No trades in this pool within 120 s before the fill"],
    });
    usdIn = usdOut;
  });

  const shape: Swap["shape"] = legs.length === 1 ? "simple" : "multi";
  const swap: Swap = {
    txHash, slot, timestamp, legs, shape,
    inputToken: legs[0].fromToken,
    outputToken: legs[legs.length - 1].toToken,
    inputAmount: legs[0].fromAmount,
    outputAmount: legs[legs.length - 1].toAmount,
    notionalUsd: s.notional,
  };

  const sandwiches: Sandwich[] = [];
  if (s.sandwich) {
    const l = legs[0];
    const attacker = addr();
    const profitUsd = (s.notional * Math.max(10, s.costBps[0] * 0.6)) / 10_000;
    const share = s.sandwich === "confirmed" ? 1 : 0.62;
    sandwiches.push({
      legId: l.id,
      pool: l.pool,
      tier: s.sandwich,
      front: { txHash: sig(), slot, txIndex: 211, signer: attacker, amountIn: dec(2400 / USD[l.fromToken]), amountOut: dec(2390 / USD[l.toToken]), tokenIn: l.fromToken, tokenOut: l.toToken },
      victim: { txHash, slot, txIndex: 212 },
      back: { txHash: sig(), slot, txIndex: s.sandwich === "confirmed" ? 213 : 219, signer: s.sandwich === "confirmed" ? attacker : addr(), amountIn: dec(2390 / USD[l.toToken]), amountOut: dec((2400 + profitUsd) / USD[l.fromToken]), tokenIn: l.toToken, tokenOut: l.fromToken },
      linkedBy: s.sandwich === "confirmed" ? "same-signer" : "same-program",
      unwindRatio: s.sandwich === "confirmed" ? 0.998 : 0.91,
      partial: s.sandwich !== "confirmed",
      attackerProfitInput: dec(profitUsd / USD[l.fromToken]),
      attackerProfitUsd: profitUsd,
      coVictims: s.sandwich === "confirmed" ? 0 : 2,
      victimShare: share,
      extractionUsd: s.sandwich === "unverified" ? null : profitUsd * share,
    });
  }

  const counted = sandwiches.filter((x) => x.tier !== "unverified");
  const sandwichUsd = counted.reduce((a, x) => a + (x.extractionUsd ?? 0), 0);
  const allMeasured = legAnalyses.every((l) => l.costUsd !== null);
  const priceCostUsd = allMeasured ? legAnalyses.reduce((a, l) => a + (l.costUsd ?? 0), 0) : null;
  const minConf: Confidence = s.confidence.includes("low") ? "low" : s.confidence.includes("medium") ? "medium" : "high";
  const included = minConf !== "low" && priceCostUsd !== null;
  const lastLeg = legs[legs.length - 1];

  return {
    swap,
    legs: legAnalyses,
    sandwiches,
    fees: feeAnalysis(s, lastLeg.toToken, Number(lastLeg.toAmount)),
    priceCostUsd,
    priceCostBps: priceCostUsd !== null ? Math.round((priceCostUsd / s.notional) * 1_000_000) / 100 : null,
    priceBandUsd: allMeasured ? bandsUsd.reduce((a, b) => a + b, 0) : null,
    sandwichUsd,
    impactUsd: included ? (priceCostUsd as number) - sandwichUsd : null,
    confidence: minConf,
    included,
    exclusionReasons: included ? [] : legAnalyses.flatMap((l) => (l.confidence === "low" ? l.reasons : [])),
  };
}

const SCENARIOS: Scenario[] = [
  { pairs: [[T.SOL, T.BONK]], notional: 1840, costBps: [148], confidence: ["high"], sandwich: "confirmed", jupiter: true, fees: { tipLamports: 1_000_000 } },
  { pairs: [[T.USDC, T.SOL]], notional: 5200, costBps: [6.2], confidence: ["high"] },
  { pairs: [[T.SOL, T.TAIL]], notional: 310, costBps: [0], confidence: ["low"] },
  { pairs: [[T.WIF, T.SOL]], notional: 940, costBps: [-9.4], confidence: ["high"] },
  { pairs: [[T.SOL, T.WIF]], notional: 1260, costBps: [92], confidence: ["medium"], sandwich: "probable", jupiter: true },
  { pairs: [[T.JUP, T.SOL], [T.SOL, T.BONK]], notional: 720, costBps: [14, 31], confidence: ["high", "medium"] },
  { pairs: [[T.SOL, T.USDC]], notional: 2400, costBps: [4.1], confidence: ["high"], residual: true },
  { pairs: [[T.BONK, T.SOL]], notional: 410, costBps: [38], confidence: ["medium"], fees: { walletIsFeePayer: false } },
  { pairs: [[T.SOL, T.JUP]], notional: 180, costBps: [21], confidence: ["high"], sandwich: "unverified" },
  { pairs: [[T.SOL, T.TAIL]], notional: 95, costBps: [260], confidence: ["medium"], failed: true },
  { pairs: [[T.USDC, T.WIF]], notional: 640, costBps: [17], confidence: ["high"], feesUnavailable: true },
  { pairs: [[T.TAIL, T.SOL]], notional: 150, costBps: [0], confidence: ["low"] },
];

const PAIRS: [string, string][] = [[T.SOL, T.USDC], [T.USDC, T.SOL], [T.SOL, T.BONK], [T.WIF, T.USDC], [T.SOL, T.JUP], [T.BONK, T.SOL]];

function fillerScenarios(n: number): Scenario[] {
  return Array.from({ length: n }, (_, i) => {
    const high = rand() > 0.35;
    return {
      pairs: [PAIRS[i % PAIRS.length]],
      notional: Math.round(60 + rand() * 3000),
      costBps: [Math.round((high ? 3 + rand() * 30 : 10 + rand() * 90) * 10) / 10],
      confidence: [high ? "high" : "medium"],
      jupiter: rand() > 0.6,
      noCross: rand() > 0.8,
    };
  });
}

export interface MockReport {
  payload: SwapsPayload;
  rows: SwapAnalysis[];
}

/** Same output on every call (the PRNG is reseeded). */
export function buildMockReport(): MockReport {
  rand = rng(42);
  const rows = [...SCENARIOS, ...fillerScenarios(18)].map(build).sort((a, b) => b.swap.timestamp - a.swap.timestamp);
  const payload: SwapsPayload = {
    wallet: WALLET,
    fromSec: TO_SEC - 7 * 86_400,
    toSec: TO_SEC,
    windowDays: 7,
    totalTradesSeen: 41,
    swapsFound: rows.length + 9,
    truncated: true,
    swaps: rows.map((r) => r.swap),
    solUsdFallback: SOL_USD,
    botLikely: false,
    botReasons: [],
    tokens: TOKENS,
  };
  return { payload, rows };
}
