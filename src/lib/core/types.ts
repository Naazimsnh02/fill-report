/**
 * Core domain types for Fill Report. Everything here is plain, serialisable
 * data so it can travel from API routes to the browser and into snapshots.
 * Token amounts stay as decimal strings (exact); computed money is number.
 */

export type Address = string;

/** One AMM hop as reported by CoinGecko (a trade record). */
export interface Leg {
  id: string; // CoinGecko trade id
  txHash: string;
  slot: number;
  timestamp: number; // unix seconds (1s resolution, CoinGecko block_timestamp)
  ixIndex: number; // instruction index parsed from the trade id, used to order hops
  pool: Address;
  dex: string;
  signer: Address;
  fromToken: Address;
  toToken: Address;
  fromAmount: string;
  toAmount: string;
  fromUsd: number | null; // CoinGecko USD price of fromToken for this trade
  toUsd: number | null;
  volumeUsd: number | null;
  anomalous: boolean;
}

export type SwapShape = "simple" | "split" | "multi" | "cyclic";

/** A user swap = all legs that share a transaction. */
export interface Swap {
  txHash: string;
  slot: number;
  timestamp: number;
  legs: Leg[];
  shape: SwapShape;
  inputToken: Address; // net-spent token (first leg's input for cyclic)
  outputToken: Address; // net-received token (same as input for cyclic)
  inputAmount: string; // net amount spent
  outputAmount: string; // net amount received (gross out of last hop for cyclic)
  notionalUsd: number | null; // USD value of the input at CoinGecko's trade price
}

/** A trade by anyone in a pool (from CoinGecko pool trades). */
export interface PoolTrade {
  id: string;
  txHash: string;
  slot: number;
  timestamp: number;
  signer: Address;
  fromToken: Address;
  toToken: Address;
  fromAmount: string;
  toAmount: string;
  volumeUsd: number | null;
  anomalous: boolean;
}

export type Confidence = "high" | "medium" | "low";

export interface ReferenceEvidenceTrade {
  txHash: string;
  slot: number;
  side: "same" | "opposite"; // same direction as the user's hop, or opposite
  rate: string; // output-token per input-token implied by this trade (user's direction)
  volumeUsd: number | null;
}

/** Pre-trade reference for one hop, in the hop's own units (toToken per fromToken). */
export interface LegReference {
  method: "two-sided-mid" | "one-sided-same" | "one-sided-opposite" | "none";
  rate: string | null; // reference toToken per fromToken
  ageSlots: number | null; // user's slot − newest reference trade slot
  ageSeconds: number | null;
  tradesPrior60s: number;
  bandBps: number | null; // ± uncertainty of the reference itself
  evidence: ReferenceEvidenceTrade[];
  cutoffSlot: number; // only trades in slots strictly below this were eligible
}

export interface CrossCheck {
  pool: Address;
  token: Address; // token whose USD price the candle gives
  realisedUsd: number | null; // USD price of `token` implied by the user's own fill
  dex: string | null;
  candleStart: number; // unix seconds, 15 s candle
  candleCloseUsd: number;
  impliedUsd: number; // USD price of the non-anchor token implied by the pre-trade reference
  diffBps: number;
  agrees: boolean;
}

export interface LegAnalysis {
  legId: string;
  pool: Address;
  dex: string;
  reference: LegReference;
  realisedRate: string; // toAmount / fromAmount
  costBps: number | null; // (1 − realised/reference) × 1e4, positive = worse than reference
  costInputUnits: string | null; // fromAmount − toAmount / referenceRate
  costUsd: number | null;
  crossCheck: CrossCheck | null;
  confidence: Confidence;
  reasons: string[]; // why the confidence is what it is
}

export interface SandwichTradeRef {
  txHash: string;
  slot: number;
  txIndex: number | null;
  signer: Address;
  amountIn: string;
  amountOut: string;
  tokenIn: Address;
  tokenOut: Address;
}

export interface Sandwich {
  legId: string;
  pool: Address;
  /** confirmed/probable count in totals; unverified is shown as a lead only. */
  tier: "confirmed" | "probable" | "unverified";
  front: SandwichTradeRef;
  victim: { txHash: string; slot: number; txIndex: number | null };
  back: SandwichTradeRef;
  linkedBy: "same-signer" | "same-program";
  unwindRatio: number; // back amount of B sold / front amount of B bought
  partial: boolean; // unwound < 98% (multi-victim or partial unwind)
  attackerProfitInput: string; // in units of the user's input token for that hop
  attackerProfitUsd: number | null;
  coVictims: number; // other same-direction trades between front and back
  victimShare: number; // share of the extraction attributed to the user (pro rata by volume)
  extractionUsd: number | null; // attackerProfitUsd × victimShare: lower bound of user's loss
}

export interface TipLine {
  service: string;
  kind: string;
  account: Address;
  lamports: number;
  source: string;
}

export interface FeeAnalysis {
  available: boolean;
  error?: string;
  txIndex: number | null;
  failed: boolean;
  walletIsFeePayer: boolean;
  baseFeeLamports: number;
  priorityFeeLamports: number;
  tipLamports: number;
  /** Registered terminal fees + other fees in the swap tx (see reconciliation.otherFeesLamports). */
  terminalFeeLamports: number;
  tips: TipLine[];
  computeUnitsConsumed: number | null;
  router: string | null;
  solUsd: number | null;
  baseFeeUsd: number;
  priorityFeeUsd: number;
  tipUsd: number;
  terminalFeeUsd: number;
  reconciliation: {
    /** reconciled: |residual| ≤ 10k lamports; attributed: residual counted as fees charged outside the pool. */
    status: "reconciled" | "attributed" | "residual" | "unavailable";
    /** Fee-sized SOL that left the wallet beyond swap/fees/tips (unregistered transfers + attributed residual). */
    otherFeesLamports: number;
    otherTransfers: { destination: string; lamports: number }[];
    note: string | null;
    residualLamports: number | null;
    observedDeltaLamports: number | null;
    expectedDeltaLamports: number | null;
    rentDepositedLamports: number;
    rentRefundedLamports: number;
    otherTransfersOutLamports: number;
  };
  jupiter: {
    slippageBps: number;
    platformFeeBps: number;
    quotedOutRaw: string;
    receivedOutRaw: string | null;
    shortfallVsQuoteBps: number | null;
  } | null;
  warnings: string[];
}

export interface SwapAnalysis {
  swap: Swap;
  legs: LegAnalysis[];
  sandwiches: Sandwich[];
  fees: FeeAnalysis | null;
  // swap-level rollup
  priceCostUsd: number | null; // sum of hop costs vs pre-trade reference (incl. LP fee, impact, sandwich)
  priceCostBps: number | null;
  priceBandUsd: number | null; // ± uncertainty of priceCostUsd
  sandwichUsd: number; // evidenced extraction (lower bound), counted even if the benchmark is excluded
  impactUsd: number | null; // priceCost − sandwich: impact + LP fee + slippage
  confidence: Confidence;
  included: boolean; // price cost counted in totals
  exclusionReasons: string[];
}

export interface ReportMeta {
  wallet: Address;
  windowDays: number;
  fromSec: number;
  toSec: number;
  generatedAt: number;
  totalTradesSeen: number;
  swapsFound: number;
  swapsAnalysed: number;
  truncated: boolean; // more history exists beyond what we analysed
  coverageFromSec: number | null; // oldest analysed swap
  botLikely: boolean;
  botReasons: string[];
  tokens: Record<Address, TokenMeta>;
}

export interface TokenMeta {
  address: Address;
  symbol: string;
  name: string | null;
  image: string | null;
  decimals: number | null;
}
