import type { Sandwich, Swap, SwapAnalysis } from "@/lib/core/types";

/** Per-row figures used consistently by the table, worst fills and drawer. */

/** Price cost vs the pre-trade reference (includes any sandwich loss). Null if not measurable. */
export const rowCostUsd = (r: SwapAnalysis): number | null => r.priceCostUsd;

/** What this row contributes to the headline price cost, mirroring summarise(). */
export const rowCountedUsd = (r: SwapAnalysis): number => (r.included ? (r.impactUsd ?? 0) : 0) + r.sandwichUsd;

/** ± uncertainty of the cost, in bps of notional. */
export function rowBandBps(r: SwapAnalysis): number | null {
  if (r.priceBandUsd === null || !r.swap.notionalUsd) return null;
  return (r.priceBandUsd / r.swap.notionalUsd) * 10_000;
}

/** Fees and tips borne by the wallet (base + priority only when it paid the fee). */
export function rowFeesUsd(r: SwapAnalysis): number | null {
  const f = r.fees;
  if (!f?.available) return null;
  return (f.walletIsFeePayer ? f.baseFeeUsd + f.priorityFeeUsd : 0) + f.tipUsd + f.terminalFeeUsd;
}

const TIER_RANK: Record<Sandwich["tier"], number> = { confirmed: 3, probable: 2, unverified: 1 };

export function topSandwichTier(r: SwapAnalysis): Sandwich["tier"] | null {
  let best: Sandwich["tier"] | null = null;
  for (const s of r.sandwiches) if (!best || TIER_RANK[s.tier] > TIER_RANK[best]) best = s.tier;
  return best;
}

export function venueLabel(swap: Swap): string {
  const dexes = [...new Set(swap.legs.map((l) => l.dex))];
  return dexes.length === 1 ? dexes[0] : `${dexes.length} venues`;
}

export function exclusionText(r: SwapAnalysis): string {
  return r.exclusionReasons.length ? r.exclusionReasons.join(" · ") : "Not enough evidence for a reliable benchmark";
}
