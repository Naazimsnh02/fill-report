import "server-only";
import Big from "big.js";
import { getCandles15s, getPoolTradesRange, getTokenPools, type Candle } from "@/lib/coingecko/client";
import type { CgPool } from "@/lib/coingecko/schemas";
import { ANCHORS, buildCrossCheck, computeReference, costLeg, gradeLeg, STABLES } from "@/lib/core/reference";
import { rollupSwap } from "@/lib/core/report";
import { buildSandwich, consistentWithCost, countedTier, findSandwichCandidates, sameProgramPlausible, verifyOrdering, type SandwichCandidate } from "@/lib/core/sandwich";
import { toPoolTrade } from "@/lib/core/swaps";
import type { CrossCheck, FeeAnalysis, Leg, LegAnalysis, PoolTrade, Sandwich, Swap, SwapAnalysis } from "@/lib/core/types";
import { reconcileSol, type TxCosts } from "@/lib/solana/fees";
import { attributeOtherFees } from "@/lib/core/otherFees";
import { getTransactionCosts } from "@/lib/solana/transactions";

const WSOL = "So11111111111111111111111111111111111111112";
const LAMPORTS = 1_000_000_000;

/** Pool trades around a fill. Windows are snapped to a 30 s grid so nearby fills share one cached call. */
async function poolTradesAround(pool: string, ts: number): Promise<PoolTrade[] | null> {
  const bucket = Math.floor(ts / 30) * 30;
  try {
    const raw = await getPoolTradesRange(pool, bucket - 60, bucket + 40);
    return raw.map(toPoolTrade);
  } catch {
    return null;
  }
}

async function txCosts(sig: string, wallet: string): Promise<TxCosts | null> {
  try {
    return await getTransactionCosts(sig, wallet);
  } catch {
    return null;
  }
}

/* ----------------------------- cross-check ----------------------------- */

const REF_POOL = { minReserveUsd: 50_000, minVolToReserve: 0.02 } as const;

const tokenIdOf = (id: string | undefined | null) => (id ? id.replace(/^solana_/, "") : null);

/** Deepest independent, sanity-checked pool for `token` quoted in SOL/USDC/USDT, excluding `exclude`. */
export function pickIndependentPool(pools: CgPool[], token: string, exclude: Set<string>): CgPool | null {
  const ok = pools.filter((p) => {
    if (exclude.has(p.attributes.address)) return false;
    const base = tokenIdOf(p.relationships?.base_token?.data?.id);
    const quote = tokenIdOf(p.relationships?.quote_token?.data?.id);
    const other = base === token ? quote : quote === token ? base : null;
    if (!other || !ANCHORS.has(other)) return false;
    const reserve = Number(p.attributes.reserve_in_usd ?? 0);
    const vol = Number(p.attributes.volume_usd?.h24 ?? 0);
    // Spoofed-liquidity guard: reserves with almost no volume are not a market.
    return reserve >= REF_POOL.minReserveUsd && vol / reserve >= REF_POOL.minVolToReserve;
  });
  ok.sort((a, b) => Number(b.attributes.reserve_in_usd ?? 0) - Number(a.attributes.reserve_in_usd ?? 0));
  return ok[0] ?? null;
}

/** Last complete 15 s candle that ended at most 30 s before `ts`, if the pool was liquid at the time. */
export function candleBefore(candles: Candle[], ts: number): { start: number; close: number } | null {
  let best: Candle | null = null;
  for (const c of candles) if (c[0] + 15 <= ts && (!best || c[0] > best[0])) best = c;
  if (!best || ts - (best[0] + 15) > 30) return null;
  // Liquidity at the time: ≥ $5k volume or ≥ 3 active candles in the 5 minutes before the fill.
  const recent = candles.filter((c) => c[0] >= ts - 300 && c[0] + 15 <= ts);
  const vol = recent.reduce((s, c) => s + c[5], 0);
  if (vol < 5_000 && recent.length < 3) return null;
  return { start: best[0], close: best[4] };
}

async function crossCheckLeg(leg: Leg, ref: LegAnalysis["reference"], tradedPools: Set<string>): Promise<CrossCheck | null> {
  // Check the token that isn't a stablecoin (SOL in SOL/USDC; the memecoin otherwise).
  const checkToken = !STABLES.has(leg.toToken) && leg.toToken !== WSOL ? leg.toToken : !STABLES.has(leg.fromToken) && leg.fromToken !== WSOL ? leg.fromToken : leg.toToken === WSOL ? leg.toToken : leg.fromToken === WSOL ? leg.fromToken : null;
  if (!checkToken || STABLES.has(checkToken) || !ref.rate) return null;
  try {
    const pools = await getTokenPools(checkToken);
    const pool = pickIndependentPool(pools, checkToken, tradedPools);
    if (!pool) return null;
    const hourEnd = Math.ceil((leg.timestamp + 1) / 3600) * 3600;
    const candles = await getCandles15s(pool.attributes.address, checkToken, hourEnd, 1000);
    const c = candleBefore(candles, leg.timestamp);
    if (!c) return null;
    return buildCrossCheck({
      leg,
      reference: ref,
      checkToken,
      candle: { pool: pool.attributes.address, dex: tokenIdOf(pool.relationships?.dex?.data?.id), start: c.start, closeUsd: c.close },
    });
  } catch {
    return null;
  }
}

/* ------------------------------ sandwiches ----------------------------- */

/**
 * Turn amount-matched candidates into verified sandwiches using each tx's
 * position in its block (from getTransaction) and attacker linkage.
 */
async function resolveSandwich(leg: Leg, cands: SandwichCandidate[], trades: PoolTrade[], victim: TxCosts | null, wallet: string): Promise<Sandwich | null> {
  let unverified: Sandwich | null = null;
  for (const cand of cands.slice(0, 3)) {
    const [f, b] = await Promise.all([txCosts(cand.front.txHash, cand.front.signer), txCosts(cand.back.txHash, cand.back.signer)]);
    let linkedBy: "same-signer" | "same-program" | null = cand.sameSigner ? "same-signer" : null;
    if (!linkedBy && f && b) {
      const botF = f.programs.find((p) => p.label === null)?.id;
      const botB = b.programs.find((p) => p.label === null)?.id;
      const inVictim = !!botF && !!victim?.programs.some((p) => p.id === botF);
      if (
        botF &&
        botF === botB &&
        sameProgramPlausible({ unwindRatio: cand.unwindRatio, frontIn: cand.front.fromAmount, victimIn: leg.fromAmount, programInVictim: inVictim })
      )
        linkedBy = "same-program";
    }
    if (!linkedBy) continue;
    const idx = { front: f?.transactionIndex ?? null, victim: victim?.transactionIndex ?? null, back: b?.transactionIndex ?? null };
    const verdict = verifyOrdering(
      { slot: cand.front.slot, idx: idx.front },
      { slot: leg.slot, idx: idx.victim },
      { slot: cand.back.slot, idx: idx.back },
    );
    if (verdict === "rejected") continue;
    const tier = countedTier(verdict, linkedBy);
    const s = buildSandwich({ leg, candidate: cand, tier, linkedBy, idx, poolTrades: trades });
    if (tier !== "unverified") return s;
    unverified ??= s;
  }
  void wallet;
  return unverified;
}

/* --------------------------------- fees -------------------------------- */

function solUsdFor(swap: Swap, fallback: number | null): number | null {
  for (const l of swap.legs) {
    if (l.fromToken === WSOL && l.fromUsd) return l.fromUsd;
    if (l.toToken === WSOL && l.toUsd) return l.toUsd;
  }
  return fallback;
}

function swapSolNetLamports(swap: Swap): bigint {
  let net = new Big(0);
  for (const l of swap.legs) {
    if (l.toToken === WSOL) net = net.plus(l.toAmount);
    if (l.fromToken === WSOL) net = net.minus(l.fromAmount);
  }
  return BigInt(net.times(LAMPORTS).round(0, Big.roundHalfEven).toFixed(0));
}

export function buildFees(swap: Swap, c: TxCosts | null, solUsd: number | null): FeeAnalysis {
  if (!c) {
    return {
      available: false,
      error: "Transaction details unavailable from Solana RPC",
      txIndex: null,
      failed: false,
      walletIsFeePayer: false,
      baseFeeLamports: 0,
      priorityFeeLamports: 0,
      tipLamports: 0,
      terminalFeeLamports: 0,
      tips: [],
      computeUnitsConsumed: null,
      router: null,
      solUsd,
      baseFeeUsd: 0,
      priorityFeeUsd: 0,
      tipUsd: 0,
      terminalFeeUsd: 0,
      reconciliation: { status: "unavailable", residualLamports: null, observedDeltaLamports: null, expectedDeltaLamports: null, rentDepositedLamports: 0, rentRefundedLamports: 0, otherTransfersOutLamports: 0, otherFeesLamports: 0, otherTransfers: [], note: null },
      jupiter: null,
      warnings: [],
    };
  }
  const usd = (l: number) => (solUsd ? (l / LAMPORTS) * solUsd : 0);
  const transfersOut = c.sol.otherTransfersOut.reduce((s, t) => s + Number(t.lamports), 0);
  let rec: FeeAnalysis["reconciliation"] = { status: "unavailable", residualLamports: null, observedDeltaLamports: null, expectedDeltaLamports: null, rentDepositedLamports: 0, rentRefundedLamports: 0, otherTransfersOutLamports: transfersOut, otherFeesLamports: 0, otherTransfers: [], note: null };
  // Cyclic routes and CoinGecko-flagged trades are often only partly or wrongly indexed, so the
  // swap side of the equation would be unreliable. Reconcile only routes we know in full.
  const fullyKnown = swap.shape !== "cyclic" && !swap.legs.some((l) => l.anomalous);
  try {
    if (!fullyKnown) throw new Error("skip");
    const r = reconcileSol(c, swapSolNetLamports(swap));
    const notionalLamports = swap.notionalUsd && solUsd ? (swap.notionalUsd / solUsd) * LAMPORTS : null;
    const other = attributeOtherFees({ residualLamports: Number(r.residualLamports), transfersOutLamports: transfersOut, notionalLamports, swapFullyKnown: true });
    rec = {
      status: other.status,
      otherFeesLamports: other.countedLamports,
      otherTransfers: c.sol.otherTransfersOut.map((t) => ({ destination: t.destination, lamports: Number(t.lamports) })),
      note: other.note ?? r.note ?? null,
      residualLamports: Number(r.residualLamports),
      observedDeltaLamports: Number(r.observedDelta),
      expectedDeltaLamports: Number(r.expectedDelta),
      rentDepositedLamports: Number(c.sol.rentDeposited),
      rentRefundedLamports: Number(c.sol.rentRefunded),
      otherTransfersOutLamports: transfersOut,
    };
  } catch {
    /* leave unavailable */
  }
  let jupiter: FeeAnalysis["jupiter"] = null;
  if (c.jupiter) {
    const q = new Big(c.jupiter.quotedOutAmountRaw);
    const got = c.jupiter.outAmountRawObserved ? new Big(c.jupiter.outAmountRawObserved) : null;
    jupiter = {
      slippageBps: c.jupiter.slippageBps,
      platformFeeBps: c.jupiter.platformFeeBps,
      quotedOutRaw: c.jupiter.quotedOutAmountRaw,
      receivedOutRaw: c.jupiter.outAmountRawObserved ?? null,
      shortfallVsQuoteBps: got && q.gt(0) ? Math.round(Number(new Big(1).minus(got.div(q)).times(10_000)) * 100) / 100 : null,
    };
  }
  const payer = c.walletIsFeePayer;
  return {
    available: true,
    txIndex: c.transactionIndex,
    failed: c.failed,
    walletIsFeePayer: payer,
    baseFeeLamports: c.baseFeeLamports,
    priorityFeeLamports: c.priorityFeeLamports,
    tipLamports: c.tipLamports,
    terminalFeeLamports: c.terminalFeeLamports + rec.otherFeesLamports,
    tips: c.tips,
    computeUnitsConsumed: c.computeUnitsConsumed,
    router: c.router,
    solUsd,
    baseFeeUsd: payer ? usd(c.baseFeeLamports) : 0,
    priorityFeeUsd: payer ? usd(c.priorityFeeLamports) : 0,
    tipUsd: usd(c.tipLamports),
    // Registered terminal fees plus fee-sized SOL that left the wallet outside the swap (see core/otherFees.ts).
    terminalFeeUsd: usd(c.terminalFeeLamports + rec.otherFeesLamports),
    reconciliation: rec,
    jupiter,
    warnings: c.warnings,
  };
}

/* ------------------------------- pipeline ------------------------------ */

export async function analyzeSwap(swap: Swap, wallet: string, solUsdFallback: number | null): Promise<SwapAnalysis> {
  const victimCosts = await txCosts(swap.txHash, wallet);
  const tradedPools = new Set(swap.legs.map((l) => l.pool));

  const legResults = await Promise.all(
    swap.legs.map(async (leg) => {
      const trades = await poolTradesAround(leg.pool, leg.timestamp);
      const poolOk = trades !== null;
      const list = trades ?? [];

      let sandwich: Sandwich | null = null;
      if (poolOk) {
        const cands = findSandwichCandidates(leg, list, wallet);
        if (cands.length) sandwich = await resolveSandwich(leg, cands, list, victimCosts, wallet);
      }
      const referenceFor = (s: Sandwich | null) => {
        const exclude = new Set([swap.txHash]);
        let cutoff = leg.slot;
        if (s) {
          exclude.add(s.front.txHash).add(s.back.txHash);
          cutoff = Math.min(cutoff, s.front.slot);
        }
        return computeReference({ leg, poolTrades: list, cutoffSlot: cutoff, excludeTx: exclude });
      };
      let counted = sandwich && sandwich.tier !== "unverified" ? sandwich : null;
      let reference = referenceFor(counted);
      if (counted) {
        const c = costLeg(leg, reference);
        if (!consistentWithCost(counted.extractionUsd, c.costUsd, c.bandUsd)) {
          // Claimed extraction exceeds what the fill actually lost: keep it as a lead only.
          sandwich = { ...counted, tier: "unverified" };
          counted = null;
          reference = referenceFor(null);
        }
      }
      const cross = reference.rate ? await crossCheckLeg(leg, reference, tradedPools) : null;
      const { confidence, reasons } = gradeLeg(leg, reference, cross, poolOk);
      const cost = costLeg(leg, reference);
      const analysis: LegAnalysis = {
        legId: leg.id,
        pool: leg.pool,
        dex: leg.dex,
        reference,
        realisedRate: cost.realisedRate,
        costBps: cost.costBps,
        costInputUnits: cost.costInputUnits,
        costUsd: cost.costUsd,
        crossCheck: cross,
        confidence,
        reasons,
      };
      return { analysis, band: cost.bandUsd, sandwich };
    }),
  );

  const fees = buildFees(swap, victimCosts, solUsdFor(swap, solUsdFallback));
  return rollupSwap(
    swap,
    legResults.map((r) => r.analysis),
    legResults.map((r) => r.sandwich).filter((s): s is Sandwich => s !== null),
    fees,
    legResults.map((r) => r.band),
  );
}

/** Median SOL/USD across the wallet's own CoinGecko trades: a fallback for swaps that don't touch SOL. */
export function medianSolUsd(swaps: Swap[]): number | null {
  const xs: number[] = [];
  for (const s of swaps)
    for (const l of s.legs) {
      if (l.fromToken === WSOL && l.fromUsd) xs.push(l.fromUsd);
      if (l.toToken === WSOL && l.toUsd) xs.push(l.toUsd);
    }
  if (!xs.length) return null;
  xs.sort((a, b) => a - b);
  return xs[Math.floor(xs.length / 2)];
}
