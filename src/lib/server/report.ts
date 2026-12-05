import "server-only";
import { getTokensMeta, getWalletTrades } from "@/lib/coingecko/client";
import { detectBot, groupSwaps } from "@/lib/core/swaps";
import type { Swap, TokenMeta } from "@/lib/core/types";
import { medianSolUsd } from "./analyze";

export const MAX_SWAPS = 150;
export const MAX_TRADES = 900;

export interface SwapsPayload {
  wallet: string;
  fromSec: number;
  toSec: number;
  windowDays: number;
  totalTradesSeen: number;
  swapsFound: number;
  truncated: boolean;
  swaps: Swap[]; // newest first, at most MAX_SWAPS
  solUsdFallback: number | null;
  botLikely: boolean;
  botReasons: string[];
  tokens: Record<string, TokenMeta>;
}

/** Fixes the report window: `to` is the start of the current minute, so every batch sees the same data. */
export function reportWindow(days: number, nowSec = Math.floor(Date.now() / 1000)) {
  const toSec = Math.floor(nowSec / 60) * 60;
  return { fromSec: toSec - days * 86_400, toSec };
}

export async function loadSwaps(wallet: string, fromSec: number, toSec: number): Promise<{ swaps: Swap[]; totalTrades: number; truncated: boolean }> {
  const res = await getWalletTrades(wallet, fromSec, toSec, MAX_TRADES);
  const swaps = groupSwaps(res.trades, wallet);
  return { swaps, totalTrades: res.trades.length, truncated: res.truncated };
}

export async function buildSwapsPayload(wallet: string, days: number): Promise<SwapsPayload> {
  const { fromSec, toSec } = reportWindow(days);
  const { swaps, totalTrades, truncated } = await loadSwaps(wallet, fromSec, toSec);
  const analysed = swaps.slice(0, MAX_SWAPS);
  const bot = detectBot(swaps);

  const tokenAddrs = new Set<string>();
  for (const s of analysed) for (const l of s.legs) tokenAddrs.add(l.fromToken).add(l.toToken);
  const tokens: Record<string, TokenMeta> = {};
  try {
    const meta = await getTokensMeta([...tokenAddrs]);
    for (const t of meta) {
      tokens[t.attributes.address] = {
        address: t.attributes.address,
        symbol: t.attributes.symbol ?? t.attributes.address.slice(0, 4),
        name: t.attributes.name ?? null,
        image: t.attributes.image_url && t.attributes.image_url !== "missing.png" ? t.attributes.image_url : null,
        decimals: t.attributes.decimals ?? null,
      };
    }
  } catch {
    /* symbols are cosmetic; the UI falls back to short addresses */
  }

  return {
    wallet,
    fromSec,
    toSec,
    windowDays: days,
    totalTradesSeen: totalTrades,
    swapsFound: swaps.length,
    truncated: truncated || swaps.length > MAX_SWAPS,
    swaps: analysed,
    solUsdFallback: medianSolUsd(swaps),
    botLikely: bot.likely,
    botReasons: bot.reasons,
    tokens,
  };
}
