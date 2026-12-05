import "server-only";
import { createHash } from "node:crypto";
import { ed25519 } from "@noble/curves/ed25519.js";
import { base58 } from "@scure/base";
import { z } from "zod";
import { rpcCall } from "@/lib/solana/rpc";

/**
 * Server-side swap simulation through Helius `simulateTransaction`.
 * Nothing here signs or sends: the transaction is simulated with
 * `sigVerify:false`, so no wallet signature (and no SOL) is needed beyond what
 * the fee payer already holds.
 */

export const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const SOL_DECIMALS = 9;

/* ------------------------------------------------------------------ */
/* Amount helpers (exact, bigint based)                                */
/* ------------------------------------------------------------------ */

export function toUi(raw: bigint, decimals: number): string {
  const neg = raw < BigInt(0);
  const abs = neg ? -raw : raw;
  const base = BigInt(10) ** BigInt(decimals);
  const whole = abs / base;
  const frac = (abs % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole.toString()}${frac ? `.${frac}` : ""}`;
}

/** Parse a decimal UI string into base units. Returns null for malformed input; extra decimals are truncated. */
export function fromUi(ui: string, decimals: number): bigint | null {
  const m = /^(\d+)(?:\.(\d*))?$/.exec(ui.trim());
  if (!m) return null;
  const frac = (m[2] ?? "").slice(0, decimals).padEnd(decimals, "0");
  return BigInt(m[1]) * BigInt(10) ** BigInt(decimals) + BigInt(frac || "0");
}

/* ------------------------------------------------------------------ */
/* Associated token account derivation (no web3 dependency)            */
/* ------------------------------------------------------------------ */

function isOnCurve(bytes: Uint8Array): boolean {
  try {
    ed25519.Point.fromBytes(bytes, true);
    return true;
  } catch {
    return false;
  }
}

/** Solana `findProgramAddress`: highest bump whose sha256 lands off the ed25519 curve. */
function findProgramAddress(seeds: Uint8Array[], programId: string): string {
  const program = base58.decode(programId);
  const marker = new TextEncoder().encode("ProgramDerivedAddress");
  for (let bump = 255; bump >= 0; bump--) {
    const h = createHash("sha256");
    for (const s of seeds) h.update(s);
    h.update(Uint8Array.of(bump));
    h.update(program);
    h.update(marker);
    const out = new Uint8Array(h.digest());
    if (!isOnCurve(out)) return base58.encode(out);
  }
  throw new Error("Unable to derive program address");
}

export function findAta(owner: string, mint: string, tokenProgram: string = TOKEN_PROGRAM): string {
  return findProgramAddress([base58.decode(owner), base58.decode(tokenProgram), base58.decode(mint)], ATA_PROGRAM);
}

/* ------------------------------------------------------------------ */
/* Balances and mint info                                              */
/* ------------------------------------------------------------------ */

export interface MintInfo {
  decimals: number;
  tokenProgram: string;
}

const mintCache = new Map<string, MintInfo>();

const parsedMintSchema = z.object({
  value: z
    .object({
      owner: z.string(),
      data: z.object({ parsed: z.object({ info: z.object({ decimals: z.number().int().min(0).max(18) }) }) }),
    })
    .nullable(),
});

export async function getMintInfo(mint: string): Promise<MintInfo> {
  if (mint === WSOL_MINT) return { decimals: SOL_DECIMALS, tokenProgram: TOKEN_PROGRAM };
  const hit = mintCache.get(mint);
  if (hit) return hit;
  const res = parsedMintSchema.safeParse(await rpcCall("getAccountInfo", [mint, { encoding: "jsonParsed" }]));
  if (!res.success || !res.data.value) throw new SimulationInputError(`Token mint ${mint} was not found on mainnet.`);
  const info = { decimals: res.data.value.data.parsed.info.decimals, tokenProgram: res.data.value.owner };
  if (info.tokenProgram !== TOKEN_PROGRAM && info.tokenProgram !== TOKEN_2022_PROGRAM) {
    throw new SimulationInputError(`${mint} is not an SPL token mint.`);
  }
  mintCache.set(mint, info);
  return info;
}

export class SimulationInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SimulationInputError";
  }
}

const tokenAmountSchema = z.object({ amount: z.string(), decimals: z.number() });
const tokenAccountsSchema = z.object({
  value: z.array(
    z.object({
      pubkey: z.string(),
      account: z.object({
        data: z.object({ parsed: z.object({ info: z.object({ mint: z.string(), tokenAmount: tokenAmountSchema }) }) }),
      }),
    }),
  ),
});

export interface TokenHolding {
  mint: string;
  decimals: number;
  /** Sum across every token account of this mint. */
  totalRaw: bigint;
  /** Balance per token account address. */
  accounts: Record<string, bigint>;
}

export interface WalletBalances {
  lamports: bigint;
  tokens: Map<string, TokenHolding>;
}

/** Current SOL + SPL (Token and Token-2022) balances for a wallet. */
export async function getWalletBalances(wallet: string): Promise<WalletBalances> {
  const [bal, legacy, t22] = await Promise.all([
    rpcCall<{ value: number }>("getBalance", [wallet, { commitment: "confirmed" }]),
    rpcCall("getTokenAccountsByOwner", [wallet, { programId: TOKEN_PROGRAM }, { encoding: "jsonParsed", commitment: "confirmed" }]),
    rpcCall("getTokenAccountsByOwner", [wallet, { programId: TOKEN_2022_PROGRAM }, { encoding: "jsonParsed", commitment: "confirmed" }]),
  ]);
  const tokens = new Map<string, TokenHolding>();
  for (const raw of [legacy, t22]) {
    const parsed = tokenAccountsSchema.safeParse(raw);
    if (!parsed.success) continue;
    for (const { pubkey, account } of parsed.data.value) {
      const { mint, tokenAmount } = account.data.parsed.info;
      const amount = BigInt(tokenAmount.amount);
      const h = tokens.get(mint) ?? { mint, decimals: tokenAmount.decimals, totalRaw: BigInt(0), accounts: {} };
      h.totalRaw += amount;
      h.accounts[pubkey] = amount;
      tokens.set(mint, h);
    }
  }
  return { lamports: BigInt(Math.round(bal.value)), tokens };
}

/* ------------------------------------------------------------------ */
/* Simulation                                                          */
/* ------------------------------------------------------------------ */

const simAccountSchema = z
  .object({
    lamports: z.number(),
    data: z.union([
      z.object({ parsed: z.object({ info: z.object({ tokenAmount: tokenAmountSchema.optional() }).passthrough() }).passthrough() }).passthrough(),
      z.array(z.string()),
      z.unknown(),
    ]),
  })
  .passthrough()
  .nullable();

const simResultSchema = z.object({
  value: z.object({
    err: z.unknown().nullable(),
    logs: z.array(z.string()).nullable().optional(),
    unitsConsumed: z.number().nullable().optional(),
    accounts: z.array(simAccountSchema).nullable().optional(),
  }),
});

export interface BalanceChange {
  mint: string;
  /** "SOL" = native lamports plus the wallet's wSOL account (the swap wraps/unwraps SOL). */
  label: "SOL" | "token";
  /** Accounts whose balances were summed for this row. */
  accounts: string[];
  decimals: number;
  before: string;
  after: string;
  delta: string;
}

export interface SimulationResult {
  ok: boolean;
  err: string | null;
  errRaw: unknown;
  unitsConsumed: number | null;
  balanceChanges: BalanceChange[];
  /** Output amount the Jupiter program itself returned (exact, from return data), when available. */
  routerOut: { mint: string; amountUi: string } | null;
  /** Plain-language side effects worth surfacing (e.g. existing wSOL being unwrapped). */
  notes: string[];
  /** Slots: balances were read at `beforeSlot`, simulation ran at `simulatedSlot`. */
  beforeSlot: number | null;
  simulatedSlot: number | null;
  logsExcerpt: string[];
}

interface Watch {
  address: string;
  kind: "native" | "token";
}

const multipleSchema = z.object({
  context: z.object({ slot: z.number() }),
  value: z.array(simAccountSchema),
});

function readAmount(acct: z.infer<typeof simAccountSchema>, kind: Watch["kind"]): bigint {
  if (!acct) return BigInt(0);
  if (kind === "native") return BigInt(Math.round(acct.lamports));
  const data = acct.data as { parsed?: { info?: { tokenAmount?: { amount: string } } } } | undefined;
  return BigInt(data?.parsed?.info?.tokenAmount?.amount ?? "0");
}

const JUP_RETURN = /^Program return: JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4 (\S+)$/;

/** Jupiter's route instructions return the output amount as a little-endian u64. */
function jupiterReturnedOut(logs: string[]): bigint | null {
  for (let i = logs.length - 1; i >= 0; i--) {
    const m = JUP_RETURN.exec(logs[i]);
    if (!m) continue;
    const bytes = Buffer.from(m[1], "base64");
    if (bytes.length < 8) return null;
    return bytes.readBigUInt64LE(0);
  }
  return null;
}

/**
 * Simulate an unsigned swap transaction for `wallet` and report balance
 * changes for `mints`. SOL is reported as native lamports plus the wallet's
 * wSOL account, because `wrapAndUnwrapSol` moves value between the two (and
 * closes the wSOL account, unwrapping anything already in it).
 */
export async function simulateSwap(
  txBase64: string,
  wallet: string,
  mints: string[],
  opts: { outputMint?: string } = {},
): Promise<SimulationResult> {
  const unique = [...new Set(mints)];
  const infos = await Promise.all(unique.map(getMintInfo));

  const watches: Watch[] = [
    { address: wallet, kind: "native" },
    { address: findAta(wallet, WSOL_MINT, TOKEN_PROGRAM), kind: "native" }, // wSOL ATA: count its lamports (amount + rent)
  ];
  const rows: { mint: string; label: "SOL" | "token"; decimals: number; idx: number[] }[] = [
    { mint: WSOL_MINT, label: "SOL", decimals: SOL_DECIMALS, idx: [0, 1] },
  ];
  unique.forEach((mint, i) => {
    if (mint === WSOL_MINT) return;
    watches.push({ address: findAta(wallet, mint, infos[i].tokenProgram), kind: "token" });
    rows.push({ mint, label: "token", decimals: infos[i].decimals, idx: [watches.length - 1] });
  });
  const addresses = watches.map((w) => w.address);

  // Read "before" at the same commitment the simulation uses, immediately before it, to keep the race window small.
  const beforeParsed = multipleSchema.safeParse(
    await rpcCall("getMultipleAccounts", [addresses, { encoding: "jsonParsed", commitment: "processed" }]),
  );
  if (!beforeParsed.success) throw new Error("Unexpected getMultipleAccounts response shape");
  const before = beforeParsed.data.value.map((a, i) => readAmount(a, watches[i].kind));
  const wsolTokensBefore = readAmount(beforeParsed.data.value[1], "token");

  const raw = await rpcCall("simulateTransaction", [
    txBase64,
    {
      encoding: "base64",
      sigVerify: false,
      replaceRecentBlockhash: true,
      commitment: "processed",
      innerInstructions: true,
      accounts: { encoding: "jsonParsed", addresses },
    },
  ]);
  const parsed = simResultSchema.safeParse(raw);
  if (!parsed.success) throw new Error("Unexpected simulateTransaction response shape");
  const { err, logs, unitsConsumed, accounts } = parsed.data.value;
  const ok = err == null;
  const after = ok ? watches.map((w, i) => readAmount(accounts?.[i] ?? null, w.kind)) : before;

  const balanceChanges: BalanceChange[] = rows.map((r) => {
    const b = r.idx.reduce((s, i) => s + before[i], BigInt(0));
    const a = r.idx.reduce((s, i) => s + after[i], BigInt(0));
    return {
      mint: r.mint,
      label: r.label,
      accounts: r.idx.map((i) => addresses[i]),
      decimals: r.decimals,
      before: toUi(b, r.decimals),
      after: toUi(a, r.decimals),
      delta: toUi(a - b, r.decimals),
    };
  });

  const notes: string[] = [];
  if (ok && wsolTokensBefore > BigInt(0) && after[1] === BigInt(0)) {
    notes.push(
      `This swap closes your wrapped-SOL account and unwraps the ${toUi(wsolTokensBefore, SOL_DECIMALS)} wSOL already in it into native SOL. The SOL row nets this out.`,
    );
  }
  if (ok) notes.push("The SOL change includes the network fee, the priority fee and any token-account rent.");

  let routerOut: SimulationResult["routerOut"] = null;
  const outMint = opts.outputMint;
  if (ok && outMint) {
    const out = jupiterReturnedOut(logs ?? []);
    const dec = outMint === WSOL_MINT ? SOL_DECIMALS : infos[unique.indexOf(outMint)]?.decimals;
    if (out !== null && dec !== undefined) routerOut = { mint: outMint, amountUi: toUi(out, dec) };
  }

  return {
    ok,
    err: ok ? null : describeSimError(err, logs ?? []),
    errRaw: ok ? null : err,
    unitsConsumed: unitsConsumed ?? null,
    balanceChanges,
    routerOut,
    notes,
    beforeSlot: beforeParsed.data.context.slot,
    simulatedSlot: (raw as { context?: { slot?: number } } | null)?.context?.slot ?? null,
    logsExcerpt: excerptLogs(logs ?? [], ok),
  };
}

/** Keep the interesting part of the log: errors first, else the tail. At most 30 lines. */
function excerptLogs(logs: string[], ok: boolean): string[] {
  const MAX = 30;
  if (logs.length <= MAX) return logs;
  if (!ok) {
    const idx = logs.findIndex((l) => /failed|error/i.test(l));
    if (idx >= 0) return logs.slice(Math.max(0, idx - 20), Math.max(0, idx - 20) + MAX);
  }
  return logs.slice(-MAX);
}

/* ------------------------------------------------------------------ */
/* Error mapping                                                       */
/* ------------------------------------------------------------------ */

const JUPITER_PROGRAM = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
const TOKEN_PROGRAMS = new Set([TOKEN_PROGRAM, TOKEN_2022_PROGRAM]);

/** Jupiter v6 aggregator errors (IDL). 6001 / 0x1771 is confirmed in Jupiter's docs as "Slippage tolerance exceeded". */
const JUPITER_ERRORS: Record<number, string> = {
  6000: "Jupiter found an empty route for this swap.",
  6001: "Slippage tolerance exceeded: the price moved past your cap, so the swap would have reverted (you'd only pay the network fee).",
  6017: "Exact-out amount was not matched.",
};

/** Map a TransactionError + logs to one human sentence. */
export function describeSimError(err: unknown, logs: string[]): string {
  const joined = logs.join("\n");
  if (typeof err === "string") {
    switch (err) {
      case "AccountNotFound":
        return "The wallet has no SOL at all, so it can't pay the network fee. The simulation needs a funded fee payer.";
      case "InsufficientFundsForFee":
        return "Not enough SOL to pay the network fee.";
      case "InsufficientFundsForRent":
        return "Not enough SOL to keep a token account rent-exempt after the swap.";
      case "BlockhashNotFound":
        return "The transaction's blockhash expired. Build it again.";
      default:
        return `Transaction rejected: ${err}.`;
    }
  }
  const ie = (err as { InstructionError?: [number, unknown] } | null)?.InstructionError;
  if (ie) {
    const [index, detail] = ie;
    const custom = (detail as { Custom?: number } | null)?.Custom;
    const failingProgram = failedProgram(logs);
    if (typeof custom === "number") {
      if (failingProgram === JUPITER_PROGRAM || /0x1771|SlippageToleranceExceeded/i.test(joined)) {
        if (JUPITER_ERRORS[custom]) return JUPITER_ERRORS[custom];
      }
      if (failingProgram && TOKEN_PROGRAMS.has(failingProgram) && custom === 1) {
        return "Insufficient token balance for this swap amount.";
      }
      if (failingProgram === "11111111111111111111111111111111" && custom === 1) {
        return "Insufficient SOL for this swap (amount plus fees and rent).";
      }
      return `Instruction ${index} failed with custom error ${custom} (0x${custom.toString(16)})${failingProgram ? ` in program ${failingProgram}` : ""}.`;
    }
    if (/insufficient (lamports|funds)/i.test(joined)) return "Insufficient funds for this swap amount (including fees and rent).";
    if (typeof detail === "string") return `Instruction ${index} failed: ${detail}.`;
    return `Instruction ${index} failed.`;
  }
  if (/insufficient (lamports|funds)/i.test(joined)) return "Insufficient funds for this swap amount.";
  return "The simulated transaction failed.";
}

function failedProgram(logs: string[]): string | null {
  for (const l of logs) {
    const m = /^Program (\w+) failed/.exec(l);
    if (m) return m[1];
  }
  return null;
}
