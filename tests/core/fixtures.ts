/**
 * Small hand-built fixture factories for the methodology tests.
 * Every test computes its expected values by hand in comments; these helpers
 * only fill in boring defaults.
 */
import type { RawTrade } from "@/lib/core/swaps";
import type {
  Confidence,
  FeeAnalysis,
  Leg,
  LegAnalysis,
  LegReference,
  PoolTrade,
  Sandwich,
  Swap,
  SwapAnalysis,
} from "@/lib/core/types";

export const SOL = "So11111111111111111111111111111111111111112";
export const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
export const PUMP = "PumpTokenMint1111111111111111111111111111pump";
export const XTK = "XTokenMint111111111111111111111111111111111x";

export const WALLET = "WalletUser1111111111111111111111111111111111";
export const ATTACKER = "Attacker11111111111111111111111111111111111";
export const OTHER = "OtherTrader111111111111111111111111111111111";
export const POOL = "Pool111111111111111111111111111111111111111";

let seq = 0;
const nextTx = () => `tx${++seq}`;

export function leg(p: Partial<Leg> = {}): Leg {
  return {
    id: p.id ?? `solana_${p.slot ?? 1000}_${p.txHash ?? "userTx"}_0_0`,
    txHash: "userTx",
    slot: 1000,
    timestamp: 10_000,
    ixIndex: 0,
    pool: POOL,
    dex: "raydium",
    signer: WALLET,
    fromToken: SOL,
    toToken: USDC,
    fromAmount: "10",
    toAmount: "997",
    fromUsd: 100,
    toUsd: 1,
    volumeUsd: 1000,
    anomalous: false,
    ...p,
  };
}

export function pt(p: Partial<PoolTrade> = {}): PoolTrade {
  const txHash = p.txHash ?? nextTx();
  return {
    id: `pt_${txHash}`,
    txHash,
    slot: 999,
    timestamp: 9_999,
    signer: OTHER,
    fromToken: SOL,
    toToken: USDC,
    fromAmount: "1",
    toAmount: "100",
    volumeUsd: 100,
    anomalous: false,
    ...p,
  };
}

/** A pool trade in the same direction as a SOL→USDC hop at `rate` USDC per SOL (1 SOL in). */
export const sameAt = (rate: string, p: Partial<PoolTrade> = {}) =>
  pt({ fromToken: SOL, toToken: USDC, fromAmount: "1", toAmount: rate, ...p });
/** A pool trade in the opposite direction (USDC→SOL) implying `rate` USDC per SOL (1 SOL out). */
export const oppAt = (rate: string, p: Partial<PoolTrade> = {}) =>
  pt({ fromToken: USDC, toToken: SOL, fromAmount: rate, toAmount: "1", ...p });

export function raw(p: {
  slot?: number;
  tx: string;
  ix: number;
  signer?: string;
  from: string;
  to: string;
  fromAmount: string;
  toAmount: string;
  fromUsd?: string | null;
  toUsd?: string | null;
  ts?: string;
  pool?: string;
  dex?: string;
  anomalous?: boolean;
  id?: string;
}): RawTrade {
  const slot = p.slot ?? 1000;
  return {
    id: p.id ?? `solana_${slot}_${p.tx}_${p.ix}_1700000000`,
    attributes: {
      block_number: slot,
      block_timestamp: p.ts ?? "2025-01-01T00:00:10Z",
      tx_hash: p.tx,
      tx_from_address: p.signer ?? WALLET,
      from_token_address: p.from,
      to_token_address: p.to,
      from_token_amount: p.fromAmount,
      to_token_amount: p.toAmount,
      price_from_in_usd: p.fromUsd === undefined ? "1" : p.fromUsd,
      price_to_in_usd: p.toUsd === undefined ? "1" : p.toUsd,
      volume_in_usd: "1",
      is_anomalous: p.anomalous ?? false,
      pool_address: p.pool ?? POOL,
      pool_dex: p.dex ?? "raydium",
    },
  };
}

export function ref(p: Partial<LegReference> = {}): LegReference {
  return {
    method: "two-sided-mid",
    rate: "100",
    ageSlots: 1,
    ageSeconds: 1,
    tradesPrior60s: 6,
    bandBps: 20,
    evidence: [],
    cutoffSlot: 1000,
    ...p,
  };
}

export function legAnalysis(p: Partial<LegAnalysis> = {}): LegAnalysis {
  return {
    legId: "leg",
    pool: POOL,
    dex: "raydium",
    reference: ref(),
    realisedRate: "99.7",
    costBps: 30,
    costInputUnits: "0.03",
    costUsd: 3,
    crossCheck: null,
    confidence: "high" as Confidence,
    reasons: ["ok"],
    ...p,
  };
}

export function swap(p: Partial<Swap> = {}): Swap {
  return {
    txHash: p.txHash ?? nextTx(),
    slot: 1000,
    timestamp: 10_000,
    legs: [leg()],
    shape: "simple",
    inputToken: SOL,
    outputToken: USDC,
    inputAmount: "10",
    outputAmount: "997",
    notionalUsd: 1000,
    ...p,
  };
}

export function sandwich(p: Partial<Sandwich> = {}): Sandwich {
  const tradeRef = {
    txHash: "f",
    slot: 1000,
    txIndex: 1,
    signer: ATTACKER,
    amountIn: "1",
    amountOut: "1",
    tokenIn: SOL,
    tokenOut: USDC,
  };
  return {
    legId: "leg",
    pool: POOL,
    tier: "confirmed",
    front: tradeRef,
    victim: { txHash: "userTx", slot: 1000, txIndex: 2 },
    back: { ...tradeRef, txHash: "b", txIndex: 3 },
    linkedBy: "same-signer",
    unwindRatio: 1,
    partial: false,
    attackerProfitInput: "0.1",
    attackerProfitUsd: 10,
    coVictims: 0,
    victimShare: 1,
    extractionUsd: 10,
    ...p,
  };
}

export function fees(p: Partial<FeeAnalysis> = {}): FeeAnalysis {
  return {
    available: true,
    txIndex: 5,
    failed: false,
    walletIsFeePayer: true,
    baseFeeLamports: 5000,
    priorityFeeLamports: 0,
    tipLamports: 0,
    terminalFeeLamports: 0,
    tips: [],
    computeUnitsConsumed: null,
    router: null,
    solUsd: 100,
    baseFeeUsd: 0,
    priorityFeeUsd: 0,
    tipUsd: 0,
    terminalFeeUsd: 0,
    reconciliation: {
      status: "reconciled",
      residualLamports: 0,
      observedDeltaLamports: 0,
      expectedDeltaLamports: 0,
      rentDepositedLamports: 0,
      rentRefundedLamports: 0,
      otherTransfersOutLamports: 0, otherFeesLamports: 0, otherTransfers: [], note: null,
    },
    jupiter: null,
    warnings: [],
    ...p,
  };
}

export function row(p: Partial<SwapAnalysis> = {}): SwapAnalysis {
  return {
    swap: swap(),
    legs: [legAnalysis()],
    sandwiches: [],
    fees: null,
    priceCostUsd: 3,
    priceCostBps: 30,
    priceBandUsd: 1,
    sandwichUsd: 0,
    impactUsd: 3,
    confidence: "high",
    included: true,
    exclusionReasons: [],
    ...p,
  };
}
