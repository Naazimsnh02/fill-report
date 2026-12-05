import Big from "./big";
import { SLOT_SECONDS } from "./reference";
import type { Leg, PoolTrade, Sandwich, SandwichTradeRef } from "./types";

/**
 * Sandwich detection, evidence first.
 *
 * For a user hop A→B in pool P at slot S we look at P's trades within ±W slots (W ≈ 1.6 s):
 *   front: someone else trades A→B in slots [S−W, S]           (pushes B's price up)
 *   back:  trades B→A in slots [S, S+W], unwinding 50–102% of the B the front bought
 *   attacker gross profit in A = back.out_A − front.in_A × (back.in_B / front.out_B) > 0
 * Front and back must be linked: same signer, or (checked by the caller with RPC)
 * the same non-router top-level program. Ordering must be proven with each
 * transaction's position in its block:
 *   confirmed — all three in the same slot, front ≤ 5 positions before the user, back ≤ 5 after
 *   probable  — strictly ordered front < user < back by (slot, position) within the window
 * Anything we can't order is reported as unverified and never counted.
 */

export const SANDWICH_PARAMS = {
  windowSlots: Math.round(1.6 / SLOT_SECONDS),
  minUnwind: 0.5,
  fullUnwind: 0.98,
  maxUnwind: 1.02,
  confirmedMaxGap: 5,
} as const;

export interface SandwichCandidate {
  front: PoolTrade;
  back: PoolTrade;
  unwindRatio: number;
  profitA: Big; // attacker gross profit in units of A (user's hop input token)
  sameSigner: boolean;
}

/** Find front/back pairs around the user's hop that match amounts and are profitable. */
export function findSandwichCandidates(leg: Leg, poolTrades: PoolTrade[], wallet: string): SandwichCandidate[] {
  const A = leg.fromToken;
  const B = leg.toToken;
  const W = SANDWICH_PARAMS.windowSlots;
  const others = poolTrades.filter((t) => t.txHash !== leg.txHash && t.signer !== wallet);
  const fronts = others.filter((t) => t.fromToken === A && t.toToken === B && t.slot >= leg.slot - W && t.slot <= leg.slot);
  const backs = others.filter((t) => t.fromToken === B && t.toToken === A && t.slot >= leg.slot && t.slot <= leg.slot + W);

  const out: SandwichCandidate[] = [];
  for (const f of fronts) {
    const fInA = new Big(f.fromAmount);
    const fOutB = new Big(f.toAmount);
    if (fInA.lte(0) || fOutB.lte(0)) continue;
    for (const b of backs) {
      if (b.slot < f.slot || b.txHash === f.txHash) continue;
      const bInB = new Big(b.fromAmount);
      const bOutA = new Big(b.toAmount);
      if (bInB.lte(0) || bOutA.lte(0)) continue;
      const ratio = Number(bInB.div(fOutB));
      if (ratio < SANDWICH_PARAMS.minUnwind || ratio > SANDWICH_PARAMS.maxUnwind) continue;
      const profitA = bOutA.minus(fInA.times(bInB.div(fOutB)));
      if (profitA.lte(0)) continue;
      out.push({ front: f, back: b, unwindRatio: ratio, profitA, sameSigner: f.signer === b.signer });
    }
  }
  // Prefer same-signer, then the closest unwind to 100%, then the tightest slot span.
  out.sort(
    (x, y) =>
      Number(y.sameSigner) - Number(x.sameSigner) ||
      Math.abs(1 - x.unwindRatio) - Math.abs(1 - y.unwindRatio) ||
      x.back.slot - x.front.slot - (y.back.slot - y.front.slot),
  );
  return out;
}

export type OrderVerdict = "confirmed" | "probable" | "unverified" | "rejected";

/** Decide the tier from (slot, position-in-block). Positions may be unknown (null). */
export function verifyOrdering(
  front: { slot: number; idx: number | null },
  victim: { slot: number; idx: number | null },
  back: { slot: number; idx: number | null },
): OrderVerdict {
  const before = (a: { slot: number; idx: number | null }, b: { slot: number; idx: number | null }): boolean | null => {
    if (a.slot !== b.slot) return a.slot < b.slot;
    if (a.idx === null || b.idx === null) return null;
    return a.idx < b.idx;
  };
  const fv = before(front, victim);
  const vb = before(victim, back);
  if (fv === false || vb === false) return "rejected";
  if (fv === null || vb === null) return "unverified";
  const sameSlot = front.slot === victim.slot && back.slot === victim.slot;
  if (
    sameSlot &&
    victim.idx! - front.idx! <= SANDWICH_PARAMS.confirmedMaxGap &&
    back.idx! - victim.idx! <= SANDWICH_PARAMS.confirmedMaxGap
  )
    return "confirmed";
  return "probable";
}

const ref = (t: PoolTrade, idx: number | null): SandwichTradeRef => ({
  txHash: t.txHash,
  slot: t.slot,
  txIndex: idx,
  signer: t.signer,
  amountIn: t.fromAmount,
  amountOut: t.toAmount,
  tokenIn: t.fromToken,
  tokenOut: t.toToken,
});

/**
 * Build the final sandwich record once ordering and linkage are known.
 * Extraction attributed to the user = attacker gross profit × user's share of
 * same-direction volume between front and back (co-victims split pro rata).
 * Gross profit ignores the attacker's own fees and tips, so it is a lower bound
 * of what the user lost.
 */
export function buildSandwich(args: {
  leg: Leg;
  candidate: SandwichCandidate;
  tier: "confirmed" | "probable" | "unverified";
  linkedBy: "same-signer" | "same-program";
  idx: { front: number | null; victim: number | null; back: number | null };
  poolTrades: PoolTrade[];
}): Sandwich {
  const { leg, candidate, tier, linkedBy, idx, poolTrades } = args;
  const { front, back } = candidate;
  const attackerTx = new Set([front.txHash, back.txHash]);
  // Other same-direction trades inside the sandwich span are potential co-victims.
  const co = poolTrades.filter(
    (t) =>
      !attackerTx.has(t.txHash) &&
      t.txHash !== leg.txHash &&
      t.signer !== leg.signer &&
      !t.anomalous &&
      t.fromToken === leg.fromToken &&
      t.toToken === leg.toToken &&
      t.slot >= front.slot &&
      t.slot <= back.slot,
  );
  const userVol = Number(leg.fromAmount);
  const coVol = co.reduce((s, t) => s + Number(t.fromAmount), 0);
  const share = userVol > 0 ? userVol / (userVol + coVol) : 0;
  const profitUsd = leg.fromUsd !== null ? Number(candidate.profitA) * leg.fromUsd : null;
  return {
    legId: leg.id,
    pool: leg.pool,
    tier,
    front: ref(front, idx.front),
    victim: { txHash: leg.txHash, slot: leg.slot, txIndex: idx.victim },
    back: ref(back, idx.back),
    linkedBy,
    unwindRatio: Math.round(candidate.unwindRatio * 10_000) / 10_000,
    partial: candidate.unwindRatio < SANDWICH_PARAMS.fullUnwind,
    attackerProfitInput: candidate.profitA.toPrecision(12),
    attackerProfitUsd: profitUsd,
    coVictims: co.length,
    victimShare: Math.round(share * 10_000) / 10_000,
    extractionUsd: profitUsd !== null ? profitUsd * share : null,
  };
}

/**
 * Linkage and counting policy, applied after ordering is known.
 *
 * Same-signer pairs are strong evidence on their own. A shared program is weaker: two unrelated
 * users of the same trading terminal also share a program. So a same-program link must look like
 * an atomic bot round trip (near-exact unwind, a front that is not dust next to the victim), the
 * program must not appear in the victim's own transaction, and it only counts when ordering is
 * tight (confirmed). A same-program "probable" is shown as a lead, never counted.
 */
export const LINK_PARAMS = {
  programMinUnwind: 0.98,
  programMaxUnwind: 1.005,
  /** Front-run input must be at least this share of the victim's input (same token). */
  programMinFrontShare: 0.25,
} as const;

export function sameProgramPlausible(args: { unwindRatio: number; frontIn: string; victimIn: string; programInVictim: boolean }): boolean {
  if (args.programInVictim) return false;
  if (args.unwindRatio < LINK_PARAMS.programMinUnwind || args.unwindRatio > LINK_PARAMS.programMaxUnwind) return false;
  const v = Number(args.victimIn);
  return v > 0 && Number(args.frontIn) >= LINK_PARAMS.programMinFrontShare * v;
}

export function countedTier(verdict: "confirmed" | "probable" | "unverified", linkedBy: "same-signer" | "same-program"): Sandwich["tier"] {
  if (verdict === "probable" && linkedBy === "same-program") return "unverified";
  return verdict;
}

/**
 * A sandwich can't have taken more than the fill cost against the pre-trade price (plus that
 * price's uncertainty). If it claims more, the detection is inconsistent and is not counted.
 */
export function consistentWithCost(extractionUsd: number | null, costUsd: number | null, bandUsd: number | null): boolean {
  if (extractionUsd === null || costUsd === null) return true;
  return extractionUsd <= costUsd + (bandUsd ?? 0) + 0.005;
}
