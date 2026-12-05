import "server-only";
import type { z } from "zod";
import { env } from "@/lib/server/env";
import { cached, TTL } from "@/lib/server/cache";
import { fetchWithRetry, UpstreamError } from "@/lib/server/http";
import { createLimiter } from "@/lib/server/limiter";
import {
  ohlcvSchema,
  poolsPageSchema,
  tokensMultiSchema,
  tradesPageSchema,
  type CgPool,
  type CgToken,
  type CgTrade,
} from "./schemas";

/**
 * Server-side CoinGecko Pro client. The API key is sent only from here
 * (header `x-cg-pro-api-key`) and never reaches the browser. Every response
 * is validated with zod and cached (see TTL choices per method).
 *
 * Analyst plan: 500 req/min. We cap in-flight requests per instance.
 */
const limit = createLimiter(10, 20);
const NETWORK = "solana";

export const CG_DOCS = {
  walletTrades: "https://docs.coingecko.com/reference/wallet-trades",
  poolTradesRange: "https://docs.coingecko.com/reference/pool-trades-contract-address-range",
  poolOhlcv: "https://docs.coingecko.com/reference/pool-ohlcv-contract-address",
  tokenPools: "https://docs.coingecko.com/reference/top-pools-contract-address",
  tokensMulti: "https://docs.coingecko.com/reference/tokens-data-contract-addresses",
} as const;

async function cgGet<S extends z.ZodTypeAny>(path: string, params: Record<string, string | number | boolean | undefined>, schema: S): Promise<z.infer<S>> {
  const { COINGECKO_API_BASE_URL, COINGECKO_PRO_API_KEY } = env();
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) qs.set(k, String(v));
  const url = `${COINGECKO_API_BASE_URL}${path}${qs.size ? `?${qs}` : ""}`;

  return limit(async () => {
    const res = await fetchWithRetry(
      url,
      { headers: { accept: "application/json", "x-cg-pro-api-key": COINGECKO_PRO_API_KEY } },
      { upstream: "CoinGecko API" },
    );
    if (!res.ok) {
      let detail = "";
      try {
        const body = (await res.json()) as { status?: { error_message?: string }; errors?: { title?: string }[] };
        detail = body.status?.error_message ?? body.errors?.[0]?.title ?? "";
      } catch {
        /* ignore */
      }
      throw new UpstreamError("CoinGecko API", res.status, `CoinGecko API ${res.status}${detail ? `: ${detail}` : ""}`);
    }
    const json = await res.json();
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new UpstreamError("CoinGecko API", 502, `Unexpected CoinGecko response shape for ${path.split("/").slice(0, 4).join("/")}`);
    }
    return parsed.data;
  });
}

export interface WalletTradesResult {
  trades: CgTrade[];
  truncated: boolean;
  pages: number;
}

/**
 * All trades of a wallet in [fromSec, toSec] (≤ 30 days, CoinGecko limit),
 * including trades CoinGecko flags as anomalous (we label them instead of hiding them).
 */
export async function getWalletTrades(wallet: string, fromSec: number, toSec: number, maxTrades = 600): Promise<WalletTradesResult> {
  // Round the window so repeated loads within a minute share a cache entry.
  const from = Math.floor(fromSec / 60) * 60;
  const to = Math.floor(toSec / 60) * 60;
  return cached(`cg:wtrades:${wallet}:${from}:${to}:${maxTrades}`, TTL.walletTrades, async () => {
    const trades: CgTrade[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await cgGet(
        `/onchain/networks/${NETWORK}/wallets/${wallet}/trades`,
        { from, to, per_page: 300, include_anomalous: true, cursor },
        tradesPageSchema,
      );
      pages++;
      trades.push(...page.data);
      cursor = page.meta?.next_cursor ?? undefined;
    } while (cursor && trades.length < maxTrades && pages < 10);
    return { trades, truncated: Boolean(cursor), pages };
  });
}

/** Trades in a pool between two unix timestamps (both must be in the past). */
export async function getPoolTradesRange(pool: string, fromSec: number, toSec: number): Promise<CgTrade[]> {
  const now = Math.floor(Date.now() / 1000);
  const to = Math.min(toSec, now - 5);
  const from = Math.min(fromSec, to - 1);
  // Windows that ended more than 10 minutes ago are history and won't change.
  const ttl = now - to > 600 ? TTL.immutable : TTL.short;
  return cached(`cg:ptrange:${pool}:${from}:${to}`, ttl, async () => {
    const out: CgTrade[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await cgGet(
        `/onchain/networks/${NETWORK}/pools/${pool}/trades/range`,
        { from, to, per_page: 300, include_anomalous: true, cursor },
        tradesPageSchema,
      );
      pages++;
      out.push(...page.data);
      cursor = page.meta?.next_cursor ?? undefined;
    } while (cursor && pages < 5);
    return out;
  });
}

/** [timestamp, open, high, low, close, volume] in USD for `token` in `pool`. */
export type Candle = [number, number, number, number, number, number];

/**
 * 15-second candles for `token` priced in USD in `pool`, up to and including the
 * candle containing `beforeSec`, newest first (CoinGecko order). Max 1000 (~4.2h).
 */
export async function getCandles15s(pool: string, token: string, beforeSec: number, limitN = 1000): Promise<Candle[]> {
  const now = Math.floor(Date.now() / 1000);
  // Snap to the candle grid so neighbouring fills share cache entries.
  const before = Math.floor(beforeSec / 15) * 15 + 14;
  const ttl = now - before > 600 ? TTL.immutable : TTL.short;
  return cached(`cg:ohlcv15:${pool}:${token}:${before}:${limitN}`, ttl, async () => {
    const res = await cgGet(
      `/onchain/networks/${NETWORK}/pools/${pool}/ohlcv/second`,
      { aggregate: 15, before_timestamp: before, limit: limitN, currency: "usd", token },
      ohlcvSchema,
    );
    return res.data.attributes.ohlcv_list as Candle[];
  });
}

/** Top pools for a token (current snapshot), CoinGecko default ordering. */
export async function getTokenPools(token: string): Promise<CgPool[]> {
  return cached(`cg:tpools:${token}`, TTL.pools, async () => {
    const res = await cgGet(`/onchain/networks/${NETWORK}/tokens/${token}/pools`, { page: 1 }, poolsPageSchema);
    return res.data;
  });
}

/** Token metadata (symbol, decimals, logo) for up to 50 addresses per call. */
export async function getTokensMeta(addresses: string[]): Promise<CgToken[]> {
  const unique = [...new Set(addresses)];
  const out: CgToken[] = [];
  for (let i = 0; i < unique.length; i += 30) {
    const chunk = unique.slice(i, i + 30).sort();
    const res = await cached(`cg:tokens:${chunk.join(",")}`, TTL.pools, () =>
      cgGet(`/onchain/networks/${NETWORK}/tokens/multi/${chunk.join(",")}`, {}, tokensMultiSchema),
    );
    out.push(...res.data);
  }
  return out;
}
