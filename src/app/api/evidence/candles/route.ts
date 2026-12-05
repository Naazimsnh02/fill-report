import { NextResponse } from "next/server";
import { getCandles15s } from "@/lib/coingecko/client";
import { isSolanaAddress } from "@/lib/core/address";
import { errorResponse, tooMany } from "@/lib/server/errors";
import { clientIp, rateLimit } from "@/lib/server/ratelimit";

/**
 * GET /api/evidence/candles?pool=…&token=…&ts=… → 15 s USD candles for `token`
 * in `pool` from ~4 minutes before to ~2 minutes after a fill (CoinGecko pool OHLCV).
 */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const pool = u.searchParams.get("pool") ?? "";
  const token = u.searchParams.get("token") ?? "";
  const ts = Number(u.searchParams.get("ts"));
  if (!isSolanaAddress(pool) || !isSolanaAddress(token) || !Number.isInteger(ts) || ts < 1_700_000_000)
    return NextResponse.json({ error: "Invalid parameters", code: "bad_request" }, { status: 400 });
  if (!rateLimit(clientIp(req), "candles", 60, 60)) return tooMany();
  try {
    const now = Math.floor(Date.now() / 1000);
    const end = Math.min(ts + 120, now);
    const candles = await getCandles15s(pool, token, end, 30);
    const window = candles.filter((c) => c[0] >= ts - 240 && c[0] <= end).sort((a, b) => a[0] - b[0]);
    return NextResponse.json(
      { pool, token, ts, candles: window, source: "CoinGecko API · onchain pool OHLCV (15s)" },
      { headers: { "cache-control": "public, max-age=300, s-maxage=86400" } },
    );
  } catch (err) {
    return errorResponse(err);
  }
}
