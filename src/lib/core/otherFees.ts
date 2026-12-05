/**
 * "Other fees in the swap transaction": SOL that left the wallet in the same
 * transaction beyond the swap itself, network fees and registered tips.
 * Typical causes are trading-terminal fees (a fixed % sent to the terminal's
 * wallet) and protocol/creator fees that some AMMs (e.g. PumpSwap) charge
 * outside the pool, so they never show up in the trade amounts.
 *
 * Both parts are measured exactly from the transaction's balances:
 *   transfers — system transfers from the wallet to accounts not in our registry
 *   residual  — observed SOL change minus the change the swap + fees explain (negative = unexplained outflow)
 *
 * They are only counted when they look like fees: the swap is fully known,
 * the residual is an outflow, and the total is at most MAX_FEE_SHARE of the swap's notional.
 * Anything larger is left visible as an unexplained residual, never counted.
 */
export const OTHER_FEES = {
  maxFeeShare: 0.03,
  reconciledToleranceLamports: 10_000,
} as const;

export interface OtherFeesInput {
  residualLamports: number | null; // observed − expected
  transfersOutLamports: number; // SOL to unregistered accounts in the same tx
  notionalLamports: number | null; // swap size in SOL terms
  swapFullyKnown: boolean; // false for cyclic / anomalous swaps
}

export interface OtherFeesResult {
  status: "reconciled" | "attributed" | "residual" | "unavailable";
  countedLamports: number; // added to "terminal & protocol fees"
  transfersLamports: number;
  residualOutLamports: number; // part of the residual attributed as fees
  note: string | null;
}

export function attributeOtherFees(i: OtherFeesInput): OtherFeesResult {
  if (!i.swapFullyKnown || i.residualLamports === null) {
    return { status: "unavailable", countedLamports: 0, transfersLamports: 0, residualOutLamports: 0, note: null };
  }
  const tol = OTHER_FEES.reconciledToleranceLamports;
  const residualOut = i.residualLamports < -tol ? -i.residualLamports : 0;
  const candidate = i.transfersOutLamports + residualOut;
  const cap = i.notionalLamports !== null ? i.notionalLamports * OTHER_FEES.maxFeeShare : null;
  const feeLike = cap !== null && candidate <= cap;

  if (i.residualLamports > tol) {
    // More SOL arrived than the swap explains: never a cost; show it, count only the transfers.
    return {
      status: "residual",
      countedLamports: feeLike ? i.transfersOutLamports : 0,
      transfersLamports: i.transfersOutLamports,
      residualOutLamports: 0,
      note: "The wallet received more SOL than the swap explains",
    };
  }
  if (!feeLike) {
    return {
      status: candidate === 0 ? "reconciled" : "residual",
      countedLamports: 0,
      transfersLamports: i.transfersOutLamports,
      residualOutLamports: 0,
      note: candidate === 0 ? null : "SOL left the wallet beyond the swap, but too much to be a fee, so it is not counted",
    };
  }
  return {
    status: residualOut > 0 ? "attributed" : "reconciled",
    countedLamports: candidate,
    transfersLamports: i.transfersOutLamports,
    residualOutLamports: residualOut,
    note: residualOut > 0 ? "Unexplained outflow attributed to fees charged outside the pool (e.g. protocol or creator fees)" : null,
  };
}
