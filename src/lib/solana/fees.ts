/**
 * Pure parsing of a `getTransaction` result (encoding "jsonParsed",
 * maxSupportedTransactionVersion 1) into what the transaction cost a wallet.
 *
 * Nothing here touches the network. All lamport amounts are exact integers.
 * Numbers stay below 2^53, and the arithmetic in `reconcileSol` uses bigint.
 *
 * Fee rules this file relies on (checked 2026-12-05, see the methodology notes in the PR):
 *  - total fee = lamports_per_signature * (tx signatures + precompile signatures) + priority fee
 *    with lamports_per_signature = 5000. Precompile signatures are the counts in the first
 *    data byte of top-level Ed25519 / Secp256k1 / Secp256r1 instructions.
 *  - legacy / v0: priority = ceil(SetComputeUnitPrice (micro-lamports/CU) * CU limit / 1e6).
 *    The limit is the SetComputeUnitLimit value, otherwise a runtime default
 *    (200k per non-builtin instruction, 3k per builtin, max 1.4M).
 *  - v1 (SIMD-0385): message.transactionConfig.priorityFee is the TOTAL priority fee in
 *    lamports. ComputeBudget instructions in a v1 transaction are no-ops and are ignored.
 *  - A failed transaction still pays the full fee, but every instruction effect
 *    (tips, transfers, swaps) is rolled back.
 *
 * The priority fee reported is what was actually charged: meta.fee - base fee. The
 * ComputeBudget / transactionConfig value is only a cross-check, and any mismatch is a warning.
 */
import { base58 } from "@scure/base";
import {
  COMPUTE_BUDGET_PROGRAM,
  ED25519_PRECOMPILE,
  JUPITER_V6,
  SECP256K1_PRECOMPILE,
  SECP256R1_PRECOMPILE,
  SYSTEM_PROGRAM,
  WSOL_MINT,
  lookupProgram,
} from "./programs";
import { lookupTipAccount, type TipKind } from "./tipAccounts";

export const LAMPORTS_PER_SIGNATURE = 5000;
export const MAX_COMPUTE_UNIT_LIMIT = 1_400_000;
export const DEFAULT_CU_PER_NON_BUILTIN_IX = 200_000;
export const DEFAULT_CU_PER_BUILTIN_IX = 3_000;
/** |residual| at or below this is treated as reconciled (covers rounding in upstream decimal amounts). */
export const RECONCILE_TOLERANCE_LAMPORTS = 10_000n;

/* ------------------------------------------------------------------ */
/* Raw RPC shapes (only the fields this parser reads)                  */
/* ------------------------------------------------------------------ */

export type RawAccountKey = string | { pubkey: string; signer?: boolean; writable?: boolean; source?: string };

export interface RawInstruction {
  programId?: string;
  programIdIndex?: number;
  program?: string;
  parsed?: unknown;
  accounts?: Array<string | number>;
  data?: string;
  stackHeight?: number | null;
}

export interface RawTokenBalance {
  accountIndex: number;
  mint: string;
  owner?: string;
  programId?: string;
  uiTokenAmount: { amount: string; decimals: number };
}

export interface RawTransactionConfig {
  priorityFee?: number | null;
  computeUnitLimit?: number | null;
  loadedAccountsDataSizeLimit?: number | null;
  heapSize?: number | null;
}

export interface RawTransactionResult {
  slot: number;
  blockTime?: number | null;
  version?: "legacy" | 0 | 1;
  transactionIndex?: number | null;
  transaction: {
    signatures: string[];
    message: {
      accountKeys: RawAccountKey[];
      instructions: RawInstruction[];
      transactionConfig?: RawTransactionConfig | null;
      header?: { numRequiredSignatures: number };
    };
  };
  meta: {
    err: unknown;
    fee: number;
    preBalances: number[];
    postBalances: number[];
    innerInstructions?: Array<{ index: number; instructions: RawInstruction[] }> | null;
    preTokenBalances?: RawTokenBalance[] | null;
    postTokenBalances?: RawTokenBalance[] | null;
    computeUnitsConsumed?: number | null;
    loadedAddresses?: { writable: string[]; readonly: string[] } | null;
  } | null;
}

/* ------------------------------------------------------------------ */
/* Output types                                                        */
/* ------------------------------------------------------------------ */

export interface TipPayment {
  service: string;
  kind: TipKind;
  account: string;
  lamports: number;
  source: string;
  /** true when paid from a System account derived from the wallet (transferWithSeed), not the wallet itself. */
  fromDerivedAccount?: boolean;
  inner: boolean;
}

export interface LamportFlow {
  account: string;
  lamports: number;
  via: string;
}

export interface SolFlows {
  /** postBalance - preBalance of the wallet's own System account (includes the fee if the wallet paid it). */
  nativeDelta: number;
  /** Change in wSOL raw amount (1 unit = 1 lamport) in token accounts owned by the wallet. */
  wsolDelta: number;
  feePaid: number;
  tipsPaid: number;
  terminalFeesPaid: number;
  /** Refundable rent the wallet put into accounts created in this tx and still open at the end. */
  rentDeposited: number;
  rentDeposits: LamportFlow[];
  /** Rent returned to the wallet by closing accounts that existed before this tx. */
  rentRefunded: number;
  rentRefunds: LamportFlow[];
  /** Accounts created and closed inside this tx (temporary wSOL etc.). Their rent round-trips and is excluded from both sides. */
  roundTripAccounts: string[];
  /** System transfers from the wallet to accounts outside the tip registry and not owned by the wallet, made outside known swap programs. */
  otherTransfersOut: Array<{ destination: string; lamports: number; via: string }>;
  otherTransfersOutLamports: number;
  /** System transfers from the wallet into its own token accounts (wrapping SOL). Informational: already inside native+wsol. */
  internalTransfersOut: number;
  /** System transfers from the wallet made inside a known swap program (swap legs, e.g. Pump.fun buys). Informational. */
  swapLegTransfersOut: number;
  /**
   * Gross SOL (native + wSOL) the wallet's accounts sent to / received from non-wallet accounts
   * inside known swap programs, from observable transfers only. Lamports moved by direct account
   * mutation (e.g. Pump.fun bonding-curve sells) are not visible here. Diagnostic: lets
   * reconcileSol explain a residual caused by a missing swap leg.
   */
  swapSolOutObserved: number;
  swapSolInObserved: number;
}

export interface JupiterDecode {
  instruction: string;
  mode: "ExactIn" | "ExactOut";
  /** ExactIn: the exact `in_amount` argument. ExactOut: the `quoted_in_amount` argument. */
  inAmountRaw: string;
  /** ExactIn: `quoted_out_amount`. ExactOut: the exact `out_amount` argument. */
  quotedOutAmountRaw: string;
  slippageBps: number;
  platformFeeBps: number;
  /** v2 instructions only. */
  positiveSlippageBps?: number;
  inputMint?: string;
  outputMint?: string;
  inAmountRawObserved?: string;
  outAmountRawObserved?: string;
  /** How the decode was checked against on-chain movements. */
  validatedBy: string;
  /** Why an observed amount is missing (cyclic route, not observable, implausibly small). */
  observedNote?: string;
}

export interface TxCosts {
  signature: string;
  slot: number;
  blockTime: number | null;
  /** Position of the tx in its block (from getTransaction). Used to verify ordering. */
  transactionIndex: number | null;
  version: "legacy" | 0 | 1;
  failed: boolean;
  feePayer: string;
  walletIsFeePayer: boolean;
  numSignatures: number;
  /** Signatures verified by precompile instructions; these are also charged the per-signature fee. */
  precompileSignatures: number;
  baseFeeLamports: number;
  priorityFeeLamports: number;
  totalFeeLamports: number;
  /** Priority fee the tx asked for (transactionConfig or ComputeBudget). null when it can't be derived. */
  expectedPriorityFeeLamports: number | null;
  priorityFeeSource: "transactionConfig" | "computeBudget" | "none";
  computeUnitsConsumed: number | null;
  computeUnitLimit: number | null;
  computeUnitLimitSource: "transactionConfig" | "computeBudget" | "default-estimate" | null;
  /** legacy/v0 SetComputeUnitPrice. Always null for v1 (no per-CU price exists there). */
  computeUnitPriceMicroLamports: number | null;
  tips: TipPayment[];
  tipLamports: number;
  terminalFeeLamports: number;
  programs: { id: string; label: string | null }[];
  router: string | null;
  sol: SolFlows;
  jupiter: JupiterDecode | null;
  /** Why `jupiter` is null when a Jupiter v6 instruction was present (null otherwise). */
  jupiterNote: string | null;
  warnings: string[];
}

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

interface ParsedIx {
  type: string;
  info: Record<string, unknown>;
}

interface NormIx {
  programId: string;
  accounts: string[];
  data: string | null;
  parsed: ParsedIx | null;
  /** index of the top-level instruction this belongs to */
  outerIndex: number;
  inner: boolean;
  /** program ids of all ancestors (top-level first), excluding itself */
  ancestors: string[];
}

const keyOf = (k: RawAccountKey): string => (typeof k === "string" ? k : k.pubkey);

function decodeData(data: string | null | undefined): Uint8Array | null {
  if (!data) return null;
  try {
    return base58.decode(data);
  } catch {
    return null;
  }
}

function readU16(b: Uint8Array, o: number): number {
  return b[o] | (b[o + 1] << 8);
}
function readU32(b: Uint8Array, o: number): number {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 0x1000000;
}
function readU64(b: Uint8Array, o: number): bigint {
  return BigInt(readU32(b, o)) + (BigInt(readU32(b, o + 4)) << 32n);
}

function asParsed(p: unknown): ParsedIx | null {
  if (p && typeof p === "object" && "type" in p && typeof (p as { type: unknown }).type === "string") {
    const info = (p as { info?: unknown }).info;
    return { type: (p as { type: string }).type, info: info && typeof info === "object" ? (info as Record<string, unknown>) : {} };
  }
  return null;
}

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && /^\d+$/.test(v)) return Number(v);
  return null;
}
function big(v: unknown): bigint | null {
  if (typeof v === "number" && Number.isSafeInteger(v)) return BigInt(v);
  if (typeof v === "string" && /^\d+$/.test(v)) return BigInt(v);
  return null;
}
const toNum = (b: bigint): number => Number(b);

/** Full account list, including addresses loaded from lookup tables when the encoding didn't inline them. */
export function accountKeyList(tx: RawTransactionResult): string[] {
  const keys = tx.transaction.message.accountKeys.map(keyOf);
  const inlined = tx.transaction.message.accountKeys.some((k) => typeof k !== "string");
  const loaded = tx.meta?.loadedAddresses;
  if (!inlined && loaded && keys.length < (tx.meta?.preBalances.length ?? 0)) {
    keys.push(...loaded.writable, ...loaded.readonly);
  }
  return keys;
}

function normalizeIx(raw: RawInstruction, keys: string[], outerIndex: number, inner: boolean, ancestors: string[]): NormIx {
  const programId = raw.programId ?? (raw.programIdIndex !== undefined ? keys[raw.programIdIndex] : "") ?? "";
  const accounts = (raw.accounts ?? []).map((a) => (typeof a === "number" ? keys[a] : a));
  let parsed = asParsed(raw.parsed);
  if (!parsed && programId === SYSTEM_PROGRAM) parsed = decodeSystemIx(decodeData(raw.data), accounts);
  return { programId, accounts, data: raw.data ?? null, parsed, outerIndex, inner, ancestors };
}

/** Fallback for System instructions that arrive unparsed (e.g. "json" encoding). */
function decodeSystemIx(d: Uint8Array | null, accounts: string[]): ParsedIx | null {
  if (!d || d.length < 4) return null;
  const tag = readU32(d, 0);
  try {
    if (tag === 2 && d.length >= 12) {
      return { type: "transfer", info: { source: accounts[0], destination: accounts[1], lamports: toNum(readU64(d, 4)) } };
    }
    if (tag === 0 && d.length >= 20) {
      return { type: "createAccount", info: { source: accounts[0], newAccount: accounts[1], lamports: toNum(readU64(d, 4)) } };
    }
    if (tag === 11 && d.length >= 12) {
      return {
        type: "transferWithSeed",
        info: { source: accounts[0], sourceBase: accounts[1], destination: accounts[2], lamports: toNum(readU64(d, 4)) },
      };
    }
    if (tag === 3 && d.length >= 4 + 32 + 8) {
      const seedLen = toNum(readU64(d, 36));
      const o = 44 + seedLen;
      if (d.length >= o + 8) {
        return { type: "createAccountWithSeed", info: { source: accounts[0], newAccount: accounts[1], lamports: toNum(readU64(d, o)) } };
      }
    }
  } catch {
    return null;
  }
  return null;
}

/** Top-level + inner instructions in execution order, each tagged with its ancestry. */
export function flattenInstructions(tx: RawTransactionResult): NormIx[] {
  const keys = accountKeyList(tx);
  const outer = tx.transaction.message.instructions;
  const innerByIndex = new Map<number, RawInstruction[]>();
  for (const g of tx.meta?.innerInstructions ?? []) innerByIndex.set(g.index, g.instructions);
  const out: NormIx[] = [];
  outer.forEach((raw, i) => {
    const top = normalizeIx(raw, keys, i, false, []);
    out.push(top);
    // stack[h] = program id at stack height h (top-level is height 1)
    const stack: string[] = [];
    stack[1] = top.programId;
    for (const r of innerByIndex.get(i) ?? []) {
      const h = typeof r.stackHeight === "number" && r.stackHeight >= 2 ? r.stackHeight : 2;
      const ancestors = stack.slice(1, h).filter((p): p is string => typeof p === "string");
      const n = normalizeIx(r, keys, i, true, ancestors);
      stack[h] = n.programId;
      stack.length = h + 1;
      out.push(n);
    }
  });
  return out;
}

/* ------------------------------------------------------------------ */
/* Compute budget                                                      */
/* ------------------------------------------------------------------ */

export interface ComputeBudgetValues {
  computeUnitLimit: number | null;
  computeUnitPriceMicroLamports: bigint | null;
}

/**
 * Decode top-level ComputeBudget instructions (legacy / v0). jsonParsed leaves them
 * unparsed, so the base58 data is decoded here:
 * discriminator 2 = SetComputeUnitLimit(u32 LE), 3 = SetComputeUnitPrice(u64 LE).
 * When an instruction repeats, the runtime rejects the tx (DuplicateInstruction), so the first one is used.
 */
export function decodeComputeBudget(instructions: RawInstruction[], keys: string[] = []): ComputeBudgetValues {
  let computeUnitLimit: number | null = null;
  let computeUnitPriceMicroLamports: bigint | null = null;
  for (const raw of instructions) {
    const pid = raw.programId ?? (raw.programIdIndex !== undefined ? keys[raw.programIdIndex] : undefined);
    if (pid !== COMPUTE_BUDGET_PROGRAM) continue;
    const d = decodeData(raw.data);
    if (!d || d.length === 0) continue;
    if (d[0] === 2 && d.length >= 5 && computeUnitLimit === null) computeUnitLimit = readU32(d, 1);
    else if (d[0] === 3 && d.length >= 9 && computeUnitPriceMicroLamports === null) computeUnitPriceMicroLamports = readU64(d, 1);
  }
  return { computeUnitLimit, computeUnitPriceMicroLamports };
}

/** Programs counted as builtins for the default compute-unit limit (SIMD-0170: 3,000 CU each). */
const BUILTIN_PROGRAMS = new Set([
  SYSTEM_PROGRAM,
  COMPUTE_BUDGET_PROGRAM,
  "AddressLookupTab1e1111111111111111111111111",
  "Vote111111111111111111111111111111111111111",
  "Stake11111111111111111111111111111111111111",
  "Config1111111111111111111111111111111111111",
  "BPFLoader1111111111111111111111111111111111",
  "BPFLoader2111111111111111111111111111111111",
  "BPFLoaderUpgradeab1e11111111111111111111111",
  "LoaderV411111111111111111111111111111111111",
  ED25519_PRECOMPILE,
  SECP256K1_PRECOMPILE,
  SECP256R1_PRECOMPILE,
]);

function defaultComputeUnitLimit(programIds: string[]): number {
  let total = 0;
  for (const p of programIds) total += BUILTIN_PROGRAMS.has(p) ? DEFAULT_CU_PER_BUILTIN_IX : DEFAULT_CU_PER_NON_BUILTIN_IX;
  return Math.min(total, MAX_COMPUTE_UNIT_LIMIT);
}

/** ceil(price * limit / 1e6), exact. */
export function legacyPriorityFee(priceMicroLamports: bigint, limit: number): number {
  const micro = priceMicroLamports * BigInt(limit);
  return toNum((micro + 999_999n) / 1_000_000n);
}

function countPrecompileSignatures(top: NormIx[]): number {
  let n = 0;
  for (const ix of top) {
    if (ix.programId === ED25519_PRECOMPILE || ix.programId === SECP256K1_PRECOMPILE || ix.programId === SECP256R1_PRECOMPILE) {
      const d = decodeData(ix.data);
      if (d && d.length > 0) n += d[0];
    }
  }
  return n;
}

/* ------------------------------------------------------------------ */
/* Token balance helpers                                               */
/* ------------------------------------------------------------------ */

interface TokenBal {
  mint: string;
  owner: string | null;
  amount: bigint;
}

function tokenBalanceMap(list: RawTokenBalance[] | null | undefined, keys: string[]): Map<string, TokenBal> {
  const m = new Map<string, TokenBal>();
  for (const b of list ?? []) {
    const acct = keys[b.accountIndex];
    if (!acct) continue;
    m.set(acct, { mint: b.mint, owner: b.owner ?? null, amount: BigInt(b.uiTokenAmount.amount) });
  }
  return m;
}

/* ------------------------------------------------------------------ */
/* Jupiter v6                                                          */
/* ------------------------------------------------------------------ */

type JupLayout = "trailing" | "ledger" | "v2";
interface JupSpec {
  name: string;
  layout: JupLayout;
  hasId: boolean;
  mode: "ExactIn" | "ExactOut";
  /** account positions from the on-chain IDL */
  src: number;
  dst: number;
  /** optional destination override (Anchor optional account = program id when unused) */
  dstOptional?: number;
  srcMint?: number;
  dstMint?: number;
  uta: number;
}

/**
 * Discriminators and account layouts come from the Jupiter v6 on-chain Anchor IDL
 * (IDL account C88XWfp26heEmDkmfSzeXP7Fd7GQJ2j9dDTUsyiZbUTa, read 2026-12-05).
 *  - route / shared_accounts_route / exact_out variants: args END with
 *    (u64, u64, slippage_bps u16, platform_fee_bps u8) after a variable-length route_plan.
 *  - *_with_token_ledger: args end with (quoted_out_amount u64, slippage_bps u16, platform_fee_bps u8).
 *    in_amount is read from the token ledger at runtime, so it is not in the data.
 *  - *_v2 / *_with_attestation: args START (after the discriminator and optional id u8) with
 *    (u64, u64, slippage_bps u16, platform_fee_bps u16, positive_slippage_bps u16), then route_plan.
 */
const JUPITER_IX_LIST: Array<[number[], JupSpec]> = [
  [[229, 23, 203, 151, 122, 227, 173, 42], { name: "route", layout: "trailing", hasId: false, mode: "ExactIn", uta: 1, src: 2, dst: 3, dstOptional: 4, dstMint: 5 }],
  [[150, 86, 71, 116, 167, 93, 14, 104], { name: "route_with_token_ledger", layout: "ledger", hasId: false, mode: "ExactIn", uta: 1, src: 2, dst: 3, dstOptional: 4, dstMint: 5 }],
  [[208, 51, 239, 151, 123, 43, 237, 92], { name: "exact_out_route", layout: "trailing", hasId: false, mode: "ExactOut", uta: 1, src: 2, dst: 3, dstOptional: 4, srcMint: 5, dstMint: 6 }],
  [[193, 32, 155, 51, 65, 214, 156, 129], { name: "shared_accounts_route", layout: "trailing", hasId: true, mode: "ExactIn", uta: 2, src: 3, dst: 6, srcMint: 7, dstMint: 8 }],
  [[230, 121, 143, 80, 119, 159, 106, 170], { name: "shared_accounts_route_with_token_ledger", layout: "ledger", hasId: true, mode: "ExactIn", uta: 2, src: 3, dst: 6, srcMint: 7, dstMint: 8 }],
  [[176, 209, 105, 168, 154, 125, 69, 62], { name: "shared_accounts_exact_out_route", layout: "trailing", hasId: true, mode: "ExactOut", uta: 2, src: 3, dst: 6, srcMint: 7, dstMint: 8 }],
  [[187, 100, 250, 204, 49, 196, 175, 20], { name: "route_v2", layout: "v2", hasId: false, mode: "ExactIn", uta: 0, src: 1, dst: 2, dstOptional: 7, srcMint: 3, dstMint: 4 }],
  [[157, 138, 184, 82, 21, 244, 243, 36], { name: "exact_out_route_v2", layout: "v2", hasId: false, mode: "ExactOut", uta: 0, src: 1, dst: 2, dstOptional: 7, srcMint: 3, dstMint: 4 }],
  [[209, 152, 83, 147, 124, 254, 216, 233], { name: "shared_accounts_route_v2", layout: "v2", hasId: true, mode: "ExactIn", uta: 1, src: 2, dst: 5, srcMint: 6, dstMint: 7 }],
  [[53, 96, 229, 202, 216, 187, 250, 24], { name: "shared_accounts_exact_out_route_v2", layout: "v2", hasId: true, mode: "ExactOut", uta: 1, src: 2, dst: 5, srcMint: 6, dstMint: 7 }],
  [[160, 117, 44, 52, 220, 77, 81, 64], { name: "route_with_attestation", layout: "v2", hasId: false, mode: "ExactIn", uta: 0, src: 1, dst: 2, dstOptional: 7, srcMint: 3, dstMint: 4 }],
  [[37, 46, 249, 126, 201, 162, 56, 202], { name: "shared_accounts_route_with_attestation", layout: "v2", hasId: true, mode: "ExactIn", uta: 1, src: 2, dst: 5, srcMint: 6, dstMint: 7 }],
];

const hex = (b: Uint8Array | number[]) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const JUPITER_IXS: ReadonlyMap<string, JupSpec> = new Map(JUPITER_IX_LIST.map(([d, spec]) => [hex(d), spec]));


interface RawJupArgs {
  amountA: bigint | null; // ExactIn: in_amount; ExactOut: out_amount
  amountB: bigint; // ExactIn: quoted_out_amount; ExactOut: quoted_in_amount
  slippageBps: number;
  platformFeeBps: number;
  positiveSlippageBps?: number;
}

function decodeJupArgs(spec: JupSpec, d: Uint8Array): RawJupArgs | null {
  const head = 8 + (spec.hasId ? 1 : 0);
  if (spec.layout === "trailing") {
    if (d.length < head + 4 + 19) return null;
    const e = d.length;
    return { amountA: readU64(d, e - 19), amountB: readU64(d, e - 11), slippageBps: readU16(d, e - 3), platformFeeBps: d[e - 1] };
  }
  if (spec.layout === "ledger") {
    if (d.length < head + 4 + 11) return null;
    const e = d.length;
    return { amountA: null, amountB: readU64(d, e - 11), slippageBps: readU16(d, e - 3), platformFeeBps: d[e - 1] };
  }
  if (d.length < head + 22 + 4) return null;
  return {
    amountA: readU64(d, head),
    amountB: readU64(d, head + 8),
    slippageBps: readU16(d, head + 16),
    platformFeeBps: readU16(d, head + 18),
    positiveSlippageBps: readU16(d, head + 20),
  };
}

function tokenAmountOf(info: Record<string, unknown>): bigint | null {
  const a = big(info.amount);
  if (a !== null) return a;
  const ta = info.tokenAmount as { amount?: unknown } | undefined;
  return ta ? big(ta.amount) : null;
}

const isTokenTransfer = (ix: NormIx) =>
  ix.parsed !== null && (ix.parsed.type === "transfer" || ix.parsed.type === "transferChecked") && ix.programId !== SYSTEM_PROGRAM;
/** SPL Token unwrapLamports: moves lamports (wSOL amount) out of a native token account to a System account. */
const isUnwrapLamports = (ix: NormIx) => ix.parsed !== null && ix.parsed.type === "unwrapLamports" && ix.programId !== SYSTEM_PROGRAM;

function sumInnerTokenFlows(ixs: NormIx[], account: string, dir: "out" | "in"): bigint | null {
  let total = 0n;
  let seen = false;
  for (const ix of ixs) {
    if (!isTokenTransfer(ix) && !(dir === "out" && isUnwrapLamports(ix))) continue;
    const side = dir === "out" ? str(ix.parsed!.info.source) : str(ix.parsed!.info.destination);
    if (side !== account) continue;
    const amt = tokenAmountOf(ix.parsed!.info);
    if (amt === null) continue;
    total += amt;
    seen = true;
  }
  return seen ? total : null;
}

function sumInnerSystemFlows(ixs: NormIx[], account: string, dir: "out" | "in"): bigint | null {
  let total = 0n;
  let seen = false;
  for (const ix of ixs) {
    if (ix.programId !== SYSTEM_PROGRAM || ix.parsed?.type !== "transfer") continue;
    const side = dir === "out" ? str(ix.parsed.info.source) : str(ix.parsed.info.destination);
    if (side !== account) continue;
    const l = big(ix.parsed.info.lamports);
    if (l === null) continue;
    total += l;
    seen = true;
  }
  return seen ? total : null;
}

const within1 = (a: bigint, b: bigint) => (a > b ? a - b : b - a) <= 1n;

interface JupContext {
  all: NormIx[];
  pre: Map<string, TokenBal>;
  post: Map<string, TokenBal>;
  wallet: string;
}

/** Observed movement of `account` in this tx: token-balance delta when both snapshots exist (or the account is new). */
function balanceDelta(ctx: JupContext, account: string, dir: "out" | "in"): bigint | null {
  const pre = ctx.pre.get(account);
  const post = ctx.post.get(account);
  if (dir === "out") {
    if (pre && post) return pre.amount - post.amount;
    return null;
  }
  if (post) return post.amount - (pre?.amount ?? 0n);
  return null;
}

/**
 * Decode one top-level Jupiter v6 instruction and check it against what actually moved.
 * The decode is returned only if the exact-side amount argument matches the observed raw
 * movement of the wallet's source (ExactIn) or destination (ExactOut) account within 1 unit.
 */
export function decodeJupiterInstruction(
  ix: { programId: string; accounts: string[]; data: string | null; outerIndex: number },
  ctx: JupContext,
): { value: JupiterDecode | null; reason: string | null } {
  const d = decodeData(ix.data);
  if (!d || d.length < 8) return { value: null, reason: "Jupiter instruction data missing or not base58" };
  const spec = JUPITER_IXS.get(hex(d.subarray(0, 8)));
  if (!spec) return { value: null, reason: null }; // not a route instruction (e.g. set_token_ledger)
  const args = decodeJupArgs(spec, d);
  if (!args) return { value: null, reason: `${spec.name}: instruction data too short for the IDL layout` };
  if (args.amountA === null) {
    return { value: null, reason: `${spec.name}: in_amount is taken from the token ledger at runtime and is not in the instruction data; cannot self-validate` };
  }
  const uta = ix.accounts[spec.uta];
  if (uta !== ctx.wallet) return { value: null, reason: `${spec.name}: user_transfer_authority is ${uta ?? "missing"}, not the wallet` };
  const src = ix.accounts[spec.src];
  let dst = ix.accounts[spec.dst];
  if (spec.dstOptional !== undefined) {
    const opt = ix.accounts[spec.dstOptional];
    if (opt && opt !== JUPITER_V6) dst = opt;
  }
  if (!src || !dst) return { value: null, reason: `${spec.name}: account list shorter than the IDL layout` };

  const scope = ctx.all.filter((n) => n.inner && n.outerIndex === ix.outerIndex);
  const nativeSrc = src === ctx.wallet;
  const nativeDst = dst === ctx.wallet;
  // When the route returns to its own source account (e.g. a round trip), the balance delta is a
  // net figure, so only the inner transfer sums describe each side.
  const sameAccount = src === dst;

  // A token-balance delta is a NET figure over the whole tx. It describes this route only if no other
  // instruction moved tokens in or out of the account (e.g. a top-level transfer that pre-funds the
  // route from the same account, as cyclic arbitrage bots do). The gross amount is the sum of token
  // transfers inside this instruction, so that is preferred.
  const touchedOutside = (acct: string) =>
    ctx.all.some(
      (n) =>
        n.outerIndex !== ix.outerIndex &&
        isTokenTransfer(n) &&
        (str(n.parsed!.info.source) === acct || str(n.parsed!.info.destination) === acct),
    );
  const observeOut = (): { amount: bigint | null; candidates: Array<[string, bigint]> } => {
    const c: Array<[string, bigint]> = [];
    const fl = nativeSrc ? sumInnerSystemFlows(scope, src, "out") : sumInnerTokenFlows(scope, src, "out");
    if (fl !== null) c.push(["inner transfers out of source account", fl]);
    const bd = nativeSrc || sameAccount || touchedOutside(src) ? null : balanceDelta(ctx, src, "out");
    if (bd !== null) c.push(["source token balance delta", bd]);
    return { amount: c[0]?.[1] ?? null, candidates: c };
  };
  const observeIn = (): { amount: bigint | null; candidates: Array<[string, bigint]> } => {
    const c: Array<[string, bigint]> = [];
    let fl: bigint | null;
    if (nativeDst) fl = sumInnerSystemFlows(scope, dst, "in");
    else {
      // What the destination account kept from this route: token transfers in, plus native SOL
      // deposited into a wSOL destination (Jupiter re-wraps SOL paid out by e.g. Pump.fun),
      // minus what left it inside the route (the platform fee is taken from the output).
      const tokIn = sumInnerTokenFlows(scope, dst, "in");
      const sysIn = sumInnerSystemFlows(scope, dst, "in");
      const tokOut = sumInnerTokenFlows(scope, dst, "out");
      fl = tokIn === null && sysIn === null ? null : (tokIn ?? 0n) + (sysIn ?? 0n) - (tokOut ?? 0n);
    }
    if (fl !== null) c.push(["inner transfers into destination account", fl]);
    const bd = nativeDst || sameAccount || touchedOutside(dst) ? null : balanceDelta(ctx, dst, "in");
    if (bd !== null) c.push(["destination token balance delta", bd]);
    return { amount: c[0]?.[1] ?? null, candidates: c };
  };

  const exactArg = args.amountA;
  const exactSide = spec.mode === "ExactIn" ? observeOut() : observeIn();
  const match = exactSide.candidates.find(([, v]) => within1(v, exactArg));
  if (!match) {
    const seen = exactSide.candidates.map(([k, v]) => `${k}=${v}`).join(", ") || "no observable movement";
    return {
      value: null,
      reason: `${spec.name}: ${spec.mode === "ExactIn" ? "in_amount" : "out_amount"} ${exactArg} does not match on-chain movement (${seen})`,
    };
  }
  const other = spec.mode === "ExactIn" ? observeIn() : observeOut();

  const mintOf = (acct: string, idx?: number) =>
    (idx !== undefined ? ix.accounts[idx] : undefined) ?? ctx.post.get(acct)?.mint ?? ctx.pre.get(acct)?.mint;

  const value: JupiterDecode = {
    instruction: spec.name,
    mode: spec.mode,
    inAmountRaw: (spec.mode === "ExactIn" ? args.amountA : args.amountB).toString(),
    quotedOutAmountRaw: (spec.mode === "ExactIn" ? args.amountB : args.amountA).toString(),
    slippageBps: args.slippageBps,
    platformFeeBps: args.platformFeeBps,
    validatedBy: match[0],
  };
  if (args.positiveSlippageBps !== undefined) value.positiveSlippageBps = args.positiveSlippageBps;
  const inMint = nativeSrc ? WSOL_MINT : mintOf(src, spec.srcMint);
  const outMint = nativeDst ? WSOL_MINT : mintOf(dst, spec.dstMint);
  if (inMint) value.inputMint = inMint;
  if (outMint) value.outputMint = outMint;
  // The non-exact side is reported only when it is unambiguous, so a net or partial figure is never
  // shown as a shortfall against the quote.
  const cyclic = inMint !== undefined && inMint === outMint;
  let otherAmount: bigint | null = other.amount;
  if (cyclic) {
    otherAmount = null;
    value.observedNote = "cyclic route (input and output mint are the same): the gross output cannot be separated from the input leg";
  } else if (otherAmount === null) {
    value.observedNote = `${spec.mode === "ExactIn" ? "output" : "input"} amount not observable from token transfers or balances`;
  } else if (spec.mode === "ExactIn" && otherAmount * 2n < args.amountB) {
    value.observedNote = `observed output ${otherAmount} is below 50% of quoted ${args.amountB}; treated as not determinable (likely a net or partial figure)`;
    otherAmount = null;
  }
  if (spec.mode === "ExactIn") {
    value.inAmountRawObserved = match[1].toString();
    if (otherAmount !== null) value.outAmountRawObserved = otherAmount.toString();
  } else {
    value.outAmountRawObserved = match[1].toString();
    if (otherAmount !== null) value.inAmountRawObserved = otherAmount.toString();
  }
  return { value, reason: null };
}

/* ------------------------------------------------------------------ */
/* Main parser                                                         */
/* ------------------------------------------------------------------ */

const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";

export function parseTransactionCosts(tx: RawTransactionResult, wallet: string): TxCosts {
  const warnings: string[] = [];
  const meta = tx.meta;
  if (!meta) throw new Error("transaction has no meta (not confirmed or pruned)");
  const msg = tx.transaction.message;
  const keys = accountKeyList(tx);
  if (!msg.accountKeys.some((k) => typeof k !== "string")) {
    warnings.push("transaction was not fetched with jsonParsed encoding; token flows may be incomplete");
  }
  const signature = tx.transaction.signatures[0];
  const version: TxCosts["version"] = tx.version === 0 || tx.version === 1 ? tx.version : "legacy";
  const failed = meta.err !== null && meta.err !== undefined;
  const feePayer = keys[0];
  const walletIsFeePayer = feePayer === wallet;
  const all = flattenInstructions(tx);
  const top = all.filter((i) => !i.inner);

  // ---- fees
  const numSignatures = tx.transaction.signatures.length;
  const precompileSignatures = countPrecompileSignatures(top);
  const baseFeeLamports = LAMPORTS_PER_SIGNATURE * (numSignatures + precompileSignatures);
  const totalFeeLamports = meta.fee;
  let priorityFeeLamports = totalFeeLamports - baseFeeLamports;
  if (priorityFeeLamports < 0) {
    warnings.push(`meta.fee ${totalFeeLamports} is below the computed base fee ${baseFeeLamports}; base-fee rules may have changed`);
    priorityFeeLamports = 0;
  }

  let expectedPriorityFeeLamports: number | null = null;
  let priorityFeeSource: TxCosts["priorityFeeSource"] = "none";
  let computeUnitLimit: number | null = null;
  let computeUnitLimitSource: TxCosts["computeUnitLimitSource"] = null;
  let computeUnitPriceMicroLamports: number | null = null;

  if (version === 1) {
    const cfg = msg.transactionConfig ?? null;
    if (!cfg) warnings.push("v1 transaction without message.transactionConfig");
    expectedPriorityFeeLamports = cfg?.priorityFee ?? 0;
    priorityFeeSource = "transactionConfig";
    if (cfg?.computeUnitLimit !== undefined && cfg?.computeUnitLimit !== null) {
      computeUnitLimit = cfg.computeUnitLimit;
      computeUnitLimitSource = "transactionConfig";
    }
    // v1 has no per-CU price; computeUnitPriceMicroLamports stays null rather than showing a derived figure.
  } else {
    const cb = decodeComputeBudget(msg.instructions, keys);
    if (cb.computeUnitLimit !== null) {
      computeUnitLimit = Math.min(cb.computeUnitLimit, MAX_COMPUTE_UNIT_LIMIT);
      computeUnitLimitSource = "computeBudget";
    } else {
      computeUnitLimit = defaultComputeUnitLimit(top.map((i) => i.programId));
      computeUnitLimitSource = "default-estimate";
    }
    if (cb.computeUnitPriceMicroLamports !== null) {
      priorityFeeSource = "computeBudget";
      computeUnitPriceMicroLamports = toNum(cb.computeUnitPriceMicroLamports);
      expectedPriorityFeeLamports = legacyPriorityFee(cb.computeUnitPriceMicroLamports, computeUnitLimit);
    } else {
      expectedPriorityFeeLamports = 0;
    }
  }
  if (expectedPriorityFeeLamports !== null && expectedPriorityFeeLamports !== priorityFeeLamports) {
    const how = computeUnitLimitSource === "default-estimate" ? " (CU limit is a default estimate)" : "";
    warnings.push(
      `charged priority fee ${priorityFeeLamports} differs from requested ${expectedPriorityFeeLamports}${how}; reported value is the charged one (meta.fee - base)`,
    );
  }

  // ---- token snapshots / wallet-owned accounts
  const pre = tokenBalanceMap(meta.preTokenBalances, keys);
  const post = tokenBalanceMap(meta.postTokenBalances, keys);
  const walletOwned = new Set<string>();
  for (const m of [pre, post]) for (const [acct, b] of m) if (b.owner === wallet) walletOwned.add(acct);

  const createdBy = new Map<string, string>(); // account -> funder
  const fundedBy = new Map<string, string>(); // first System transfer source into an account
  for (const ix of all) {
    if (ix.programId === SYSTEM_PROGRAM && ix.parsed?.type === "transfer") {
      const d = str(ix.parsed.info.destination);
      const s = str(ix.parsed.info.source);
      if (d && s && !fundedBy.has(d)) fundedBy.set(d, s);
    }
  }
  const closedTo = new Map<string, string>(); // account -> destination
  for (const ix of all) {
    const p = ix.parsed;
    if (!p) continue;
    const t = p.type;
    if (ix.programId === SYSTEM_PROGRAM && (t === "createAccount" || t === "createAccountWithSeed")) {
      const a = str(p.info.newAccount);
      const s = str(p.info.source);
      if (a && s && !createdBy.has(a)) createdBy.set(a, s);
    } else if (ix.programId === SYSTEM_PROGRAM && (t === "allocate" || t === "allocateWithSeed")) {
      // transfer + allocate + assign creation path (used by the ATA program and some routers).
      const a = str(p.info.account);
      if (a && !createdBy.has(a)) createdBy.set(a, fundedBy.get(a) ?? "unknown");
    } else if (ix.programId === ATA_PROGRAM && (t === "create" || t === "createIdempotent")) {
      const a = str(p.info.account);
      if (a && str(p.info.wallet) === wallet) walletOwned.add(a);
    } else if (t === "initializeAccount" || t === "initializeAccount2" || t === "initializeAccount3") {
      const a = str(p.info.account);
      if (a && str(p.info.owner) === wallet) walletOwned.add(a);
    } else if (t === "closeAccount") {
      const a = str(p.info.account);
      const dest = str(p.info.destination);
      if (a && dest) closedTo.set(a, dest);
      if (a && (str(p.info.owner) === wallet || str(p.info.multisigOwner) === wallet)) walletOwned.add(a);
    }
  }
  const tempAccounts = new Set([...createdBy.keys()].filter((a) => closedTo.has(a)));

  // ---- SOL flows, tips
  const tips: TipPayment[] = [];
  const sol: SolFlows = {
    nativeDelta: 0,
    wsolDelta: 0,
    feePaid: walletIsFeePayer ? totalFeeLamports : 0,
    tipsPaid: 0,
    terminalFeesPaid: 0,
    rentDeposited: 0,
    rentDeposits: [],
    rentRefunded: 0,
    rentRefunds: [],
    roundTripAccounts: [],
    otherTransfersOut: [],
    otherTransfersOutLamports: 0,
    internalTransfersOut: 0,
    swapLegTransfersOut: 0,
    swapSolOutObserved: 0,
    swapSolInObserved: 0,
  };

  const wIdx = keys.indexOf(wallet);
  if (wIdx >= 0) sol.nativeDelta = meta.postBalances[wIdx] - meta.preBalances[wIdx];
  else warnings.push("wallet is not an account of this transaction; native SOL delta is 0");

  let wsol = 0n;
  for (const acct of new Set([...pre.keys(), ...post.keys()])) {
    const a = pre.get(acct);
    const b = post.get(acct);
    const isW = (a?.mint ?? b?.mint) === WSOL_MINT && ((a?.owner ?? b?.owner) === wallet);
    if (isW) wsol += (b?.amount ?? 0n) - (a?.amount ?? 0n);
  }
  sol.wsolDelta = toNum(wsol);

  const insideKnownSwapProgram = (ix: NormIx) =>
    ix.ancestors.some((p) => {
      const k = lookupProgram(p)?.kind;
      return k === "aggregator" || k === "venue" || k === "launchpad";
    });

  let revertedTipLamports = 0;
  for (const ix of all) {
    if (ix.programId !== SYSTEM_PROGRAM || !ix.parsed) continue;
    const t = ix.parsed.type;
    const info = ix.parsed.info;
    const lamports = num(info.lamports) ?? 0;

    if (t === "transfer" || t === "transferWithSeed") {
      const source = str(info.source);
      const dest = str(info.destination);
      if (!dest) continue;
      const fromWallet = source === wallet;
      const fromDerived = t === "transferWithSeed" && !fromWallet && str(info.sourceBase) === wallet;
      if (!fromWallet && !fromDerived) continue;

      const reg = lookupTipAccount(dest);
      if (reg) {
        if (failed) {
          revertedTipLamports += lamports;
          continue;
        }
        const tip: TipPayment = { service: reg.service, kind: reg.kind, account: dest, lamports, source: reg.source, inner: ix.inner };
        if (fromDerived) tip.fromDerivedAccount = true;
        tips.push(tip);
        if (fromWallet) {
          if (reg.kind === "terminal-fee") sol.terminalFeesPaid += lamports;
          else sol.tipsPaid += lamports;
        } else {
          warnings.push(`tip of ${lamports} lamports to ${reg.service} paid from a wallet-derived (seeded) account, not the wallet's own balance`);
        }
        continue;
      }
      if (failed || !fromWallet || dest === wallet) continue;
      const parent = ix.ancestors[ix.ancestors.length - 1];
      if (ix.inner && parent === ATA_PROGRAM && t === "transfer") {
        // ATA program pre-funding a new token account (transfer + allocate + assign path).
        if (tempAccounts.has(dest) || closedTo.has(dest)) continue;
        sol.rentDeposited += lamports;
        sol.rentDeposits.push({ account: dest, lamports, via: "ata-create" });
      } else if (walletOwned.has(dest) || tempAccounts.has(dest)) {
        sol.internalTransfersOut += lamports;
      } else if (insideKnownSwapProgram(ix)) {
        sol.swapLegTransfersOut += lamports;
      } else {
        sol.otherTransfersOutLamports += lamports;
        sol.otherTransfersOut.push({ destination: dest, lamports, via: ix.inner ? "inner system transfer" : "system transfer" });
      }
    } else if (!failed && (t === "createAccount" || t === "createAccountWithSeed")) {
      const a = str(info.newAccount);
      if (!a || str(info.source) !== wallet) continue;
      if (tempAccounts.has(a)) continue; // created and closed in this tx: rent round-trips
      sol.rentDeposited += lamports;
      sol.rentDeposits.push({ account: a, lamports, via: t });
    }
  }
  if (!failed) {
    const mintOfAcct = (a: string | null) => (a ? (pre.get(a)?.mint ?? post.get(a)?.mint ?? null) : null);
    const isWalletSide = (a: string | null) => a !== null && (a === wallet || walletOwned.has(a));
    for (const ix of all) {
      const inSwap = insideKnownSwapProgram(ix);
      if (!inSwap) continue;
      if (isTokenTransfer(ix)) {
        const info = ix.parsed!.info;
        const source = str(info.source);
        const dest = str(info.destination);
        const mint = str(info.mint) ?? mintOfAcct(source) ?? mintOfAcct(dest);
        if (mint !== WSOL_MINT) continue;
        const amt = tokenAmountOf(info);
        if (amt === null) continue;
        if (isWalletSide(source) && !isWalletSide(dest)) sol.swapSolOutObserved += toNum(amt);
        else if (isWalletSide(dest) && !isWalletSide(source)) sol.swapSolInObserved += toNum(amt);
      } else if (ix.programId === SYSTEM_PROGRAM && ix.parsed?.type === "transfer") {
        const source = str(ix.parsed.info.source);
        const dest = str(ix.parsed.info.destination);
        const l = num(ix.parsed.info.lamports) ?? 0;
        if (lookupTipAccount(dest ?? "")) continue;
        if (isWalletSide(source) && !isWalletSide(dest)) sol.swapSolOutObserved += l;
        else if (isWalletSide(dest) && !isWalletSide(source)) sol.swapSolInObserved += l;
      }
    }
  }
  if (failed && revertedTipLamports > 0) {
    warnings.push(`transaction failed: ${revertedTipLamports} lamports of tip transfers were rolled back and not charged`);
  }

  if (!failed) {
    for (const [acct, dest] of closedTo) {
      if (dest !== wallet) {
        if (walletOwned.has(acct) && !tempAccounts.has(acct)) {
          warnings.push(`wallet-owned account ${acct} was closed to ${dest}, not to the wallet`);
        }
        continue;
      }
      if (tempAccounts.has(acct)) {
        if (createdBy.get(acct) === wallet) sol.roundTripAccounts.push(acct);
        else warnings.push(`account ${acct} was created by ${createdBy.get(acct)} and closed to the wallet in the same tx; refund not attributed`);
        continue;
      }
      const i = keys.indexOf(acct);
      if (i < 0) {
        warnings.push(`closed account ${acct} not found in account keys`);
        continue;
      }
      const preLamports = meta.preBalances[i];
      if (preLamports === 0) {
        warnings.push(`account ${acct} closed to the wallet had no lamports before the tx; refund not attributed`);
        continue;
      }
      const preTok = pre.get(acct);
      const rent = preTok && preTok.mint === WSOL_MINT ? preLamports - toNum(preTok.amount) : preLamports;
      sol.rentRefunded += rent;
      sol.rentRefunds.push({ account: acct, lamports: rent, via: "closeAccount" });
    }
  }

  const tipLamports = tips.filter((t) => t.kind !== "terminal-fee").reduce((s, t) => s + t.lamports, 0);
  const terminalFeeLamports = tips.filter((t) => t.kind === "terminal-fee").reduce((s, t) => s + t.lamports, 0);

  // ---- programs / router
  const seen = new Set<string>();
  const programs: TxCosts["programs"] = [];
  for (const ix of all) {
    if (!ix.programId || seen.has(ix.programId)) continue;
    seen.add(ix.programId);
    programs.push({ id: ix.programId, label: lookupProgram(ix.programId)?.label ?? null });
  }
  let router: string | null = null;
  const topKinds = top.map((i) => ({ id: i.programId, entry: lookupProgram(i.programId) }));
  const agg = topKinds.find((t) => t.entry?.kind === "aggregator");
  if (agg) router = agg.entry!.label;
  else {
    const firstNonInfra = topKinds.find((t) => t.entry && t.entry.kind !== "infra");
    if (firstNonInfra?.entry) router = firstNonInfra.entry.label;
  }

  // ---- Jupiter
  let jupiter: JupiterDecode | null = null;
  let jupiterNote: string | null = null;
  const jupTop = top.filter((i) => i.programId === JUPITER_V6);
  if (jupTop.length > 0) {
    if (failed) jupiterNote = "transaction failed; Jupiter route did not execute";
    else {
      const reasons: string[] = [];
      for (const ix of jupTop) {
        const r = decodeJupiterInstruction(ix, { all, pre, post, wallet });
        if (r.value) {
          jupiter = r.value;
          break;
        }
        if (r.reason) reasons.push(r.reason);
      }
      if (!jupiter) jupiterNote = reasons.length ? reasons.join("; ") : "no supported Jupiter route instruction at top level";
      if (jupTop.length > 1) warnings.push(`${jupTop.length} top-level Jupiter instructions; only the first validated one is decoded`);
    }
  }

  if (!walletIsFeePayer) warnings.push(`fee payer ${feePayer} is not the wallet; fees not attributed to the wallet`);

  return {
    signature,
    slot: tx.slot,
    blockTime: tx.blockTime ?? null,
    transactionIndex: typeof tx.transactionIndex === "number" ? tx.transactionIndex : null,
    version,
    failed,
    feePayer,
    walletIsFeePayer,
    numSignatures,
    precompileSignatures,
    baseFeeLamports,
    priorityFeeLamports,
    totalFeeLamports,
    expectedPriorityFeeLamports,
    priorityFeeSource,
    computeUnitsConsumed: meta.computeUnitsConsumed ?? null,
    computeUnitLimit,
    computeUnitLimitSource,
    computeUnitPriceMicroLamports,
    tips,
    tipLamports,
    terminalFeeLamports,
    programs,
    router,
    sol,
    jupiter,
    jupiterNote,
    warnings,
  };
}

/* ------------------------------------------------------------------ */
/* Reconciliation                                                      */
/* ------------------------------------------------------------------ */

export interface SolReconciliation {
  expectedDelta: bigint;
  observedDelta: bigint;
  residualLamports: bigint;
  status: "reconciled" | "residual";
  /** Explanation for a residual when one can be matched to an observed swap leg; otherwise null. */
  note: string | null;
}

/**
 * "Every lamport accounted for" check for the wallet's SOL in one transaction.
 *
 *   expectedDelta = swapSolNet
 *                 - feePaid            (only if the wallet paid the fee)
 *                 - tipsPaid           (jito + landing tips from the wallet)
 *                 - terminalFeesPaid   (registry; currently empty)
 *                 - otherTransfersOutLamports (system transfers to non-registry, non-wallet accounts outside swap programs)
 *                 - rentDeposited      (refundable rent put into accounts still open after the tx)
 *                 + rentRefunded       (rent returned by closing accounts that existed before the tx)
 *   observedDelta = nativeDelta + wsolDelta
 *   residual      = observedDelta - expectedDelta
 *
 * `swapSolNetLamports` is the wallet's net SOL from the swap legs (positive = received),
 * converted exactly by the caller from the upstream decimal amount. Wrapping/unwrapping
 * and temporary wSOL accounts cancel out inside native+wsol, so they are not terms.
 * |residual| <= 10,000 lamports counts as reconciled.
 *
 * swapSolNetLamports must be the net of ALL swap legs in the tx. A multi-hop or cyclic route
 * produces one upstream trade row per pool, and passing a single row leaves the other leg as a
 * residual. When the residual matches an observed SOL leg, `note` says so.
 */
export function reconcileSol(costs: Pick<TxCosts, "sol">, swapSolNetLamports: bigint): SolReconciliation {
  const s = costs.sol;
  const B = (n: number) => BigInt(n);
  const expectedDelta =
    swapSolNetLamports - B(s.feePaid) - B(s.tipsPaid) - B(s.terminalFeesPaid) - B(s.otherTransfersOutLamports) - B(s.rentDeposited) + B(s.rentRefunded);
  const observedDelta = B(s.nativeDelta) + B(s.wsolDelta);
  const residualLamports = observedDelta - expectedDelta;
  const absOf = (v: bigint) => (v < 0n ? -v : v);
  const status = absOf(residualLamports) <= RECONCILE_TOLERANCE_LAMPORTS ? "reconciled" : "residual";
  let note: string | null = null;
  if (status === "residual") {
    const out = B(s.swapSolOutObserved ?? 0);
    const inn = B(s.swapSolInObserved ?? 0);
    const observedNet = inn - out;
    if (out > 0n && absOf(residualLamports + out) <= RECONCILE_TOLERANCE_LAMPORTS) {
      note = `residual equals the SOL input leg (${out} lamports sent into the route): the swap amount supplied covers only the output leg of a multi-leg or cyclic route; pass the net SOL of all legs (observed on-chain: ${observedNet})`;
    } else if (inn > 0n && absOf(residualLamports - inn) <= RECONCILE_TOLERANCE_LAMPORTS) {
      note = `residual equals the SOL output leg (${inn} lamports received from the route): the swap amount supplied covers only the input leg of a multi-leg or cyclic route; pass the net SOL of all legs (observed on-chain: ${observedNet})`;
    } else if ((out > 0n || inn > 0n) && absOf(observedNet - swapSolNetLamports) > RECONCILE_TOLERANCE_LAMPORTS && absOf(residualLamports - (observedNet - swapSolNetLamports)) <= RECONCILE_TOLERANCE_LAMPORTS) {
      note = `supplied swap SOL net ${swapSolNetLamports} differs from the observed route SOL net ${observedNet}; the residual is that difference`;
    }
  }
  return { expectedDelta, observedDelta, residualLamports, status, note };
}
