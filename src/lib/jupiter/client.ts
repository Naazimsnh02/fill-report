import "server-only";
import { z } from "zod";
import { env } from "@/lib/server/env";
import { fetchWithRetry, UpstreamError } from "@/lib/server/http";
import { createLimiter } from "@/lib/server/limiter";

/**
 * Jupiter Metis Swap API (v1) client. Server-only: the API key is read from
 * .env and sent only as the `x-api-key` header from this process.
 *
 *   GET  https://api.jup.ag/swap/v1/quote
 *   POST https://api.jup.ag/swap/v1/swap
 *
 * We only ever request an UNSIGNED transaction for simulation; nothing here
 * signs or submits.
 */
const BASE = "https://api.jup.ag/swap/v1";
const UPSTREAM = "Jupiter";
const limit = createLimiter(2, 300);

const swapInfoSchema = z
  .object({
    ammKey: z.string(),
    label: z.string().optional().nullable(),
    inputMint: z.string(),
    outputMint: z.string(),
    inAmount: z.string(),
    outAmount: z.string(),
  })
  .passthrough();

export const quoteSchema = z
  .object({
    inputMint: z.string(),
    inAmount: z.string().regex(/^\d+$/),
    outputMint: z.string(),
    outAmount: z.string().regex(/^\d+$/),
    otherAmountThreshold: z.string().regex(/^\d+$/),
    swapMode: z.enum(["ExactIn", "ExactOut"]),
    slippageBps: z.number().int(),
    priceImpactPct: z.string(),
    routePlan: z.array(z.object({ swapInfo: swapInfoSchema, percent: z.number().nullable().optional() }).passthrough()).min(1),
    contextSlot: z.number().optional(),
  })
  // Jupiter wants the quote echoed back verbatim to /swap, so keep unknown keys.
  .passthrough();

export type JupiterQuote = z.infer<typeof quoteSchema>;

const swapSchema = z
  .object({
    swapTransaction: z.string().min(1),
    lastValidBlockHeight: z.number(),
    prioritizationFeeLamports: z.number().optional(),
    computeUnitLimit: z.number().optional(),
    simulationError: z.unknown().optional().nullable(),
  })
  .passthrough();

export type JupiterSwap = z.infer<typeof swapSchema>;

function headers(json = false): HeadersInit {
  const h: Record<string, string> = { accept: "application/json" };
  const key = env().JUPITER_API_KEY;
  if (key) h["x-api-key"] = key;
  if (json) h["content-type"] = "application/json";
  return h;
}

/** Jupiter's error bodies are `{ error, errorCode? }`; surface the message, never the request URL. */
async function readError(res: Response): Promise<UpstreamError> {
  let msg = `Jupiter returned ${res.status}`;
  try {
    const body = (await res.json()) as { error?: unknown; errorCode?: unknown };
    if (typeof body.error === "string") msg = `Jupiter: ${body.error.slice(0, 200)}`;
    if (body.errorCode === "COULD_NOT_FIND_ANY_ROUTE") msg = "Jupiter couldn't find a route for this pair and amount.";
    if (body.errorCode === "TOKEN_NOT_TRADABLE") msg = "Jupiter says this token isn't tradable.";
  } catch {
    /* non-JSON body */
  }
  return new UpstreamError(UPSTREAM, res.status, msg);
}

export async function getQuote(p: { inputMint: string; outputMint: string; amount: bigint; slippageBps: number }): Promise<JupiterQuote> {
  const qs = new URLSearchParams({
    inputMint: p.inputMint,
    outputMint: p.outputMint,
    amount: p.amount.toString(),
    slippageBps: String(p.slippageBps),
    swapMode: "ExactIn",
    restrictIntermediateTokens: "true",
  });
  return limit(async () => {
    const res = await fetchWithRetry(`${BASE}/quote?${qs}`, { headers: headers() }, { upstream: UPSTREAM, attempts: 3, timeoutMs: 12_000 });
    if (!res.ok) throw await readError(res);
    const parsed = quoteSchema.safeParse(await res.json());
    if (!parsed.success) throw new UpstreamError(UPSTREAM, 502, "Jupiter returned an unexpected quote shape.");
    return parsed.data;
  });
}

/** Build an unsigned versioned transaction (base64) for the quote. */
export async function buildSwap(quote: JupiterQuote, userPublicKey: string): Promise<JupiterSwap> {
  const body = {
    quoteResponse: quote,
    userPublicKey,
    wrapAndUnwrapSol: true,
    dynamicComputeUnitLimit: true,
    // Fixed slippage: we are testing the cap the user chose, not Jupiter's auto-slippage.
    dynamicSlippage: false,
    prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 1_000_000, priorityLevel: "medium" } },
  };
  return limit(async () => {
    const res = await fetchWithRetry(
      `${BASE}/swap`,
      { method: "POST", headers: headers(true), body: JSON.stringify(body) },
      { upstream: UPSTREAM, attempts: 3, timeoutMs: 15_000 },
    );
    if (!res.ok) throw await readError(res);
    const parsed = swapSchema.safeParse(await res.json());
    if (!parsed.success) throw new UpstreamError(UPSTREAM, 502, "Jupiter returned an unexpected swap shape.");
    return parsed.data;
  });
}

export function routeLabels(q: JupiterQuote): string[] {
  return [...new Set(q.routePlan.map((r) => r.swapInfo.label || "Unknown AMM"))];
}
