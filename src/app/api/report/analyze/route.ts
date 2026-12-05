import { NextResponse } from "next/server";
import { z } from "zod";
import { isSolanaAddress } from "@/lib/core/address";
import { analyzeSwap, medianSolUsd } from "@/lib/server/analyze";
import { errorResponse, tooMany } from "@/lib/server/errors";
import { clientIp, rateLimit } from "@/lib/server/ratelimit";
import { loadSwaps } from "@/lib/server/report";

export const maxDuration = 120;

const body = z.object({
  wallet: z.string().refine(isSolanaAddress, "invalid wallet"),
  fromSec: z.number().int(),
  toSec: z.number().int(),
  txs: z.array(z.string().min(32).max(100)).min(1).max(12),
});

/**
 * POST /api/report/analyze { wallet, fromSec, toSec, txs } → SwapAnalysis[].
 * The server re-derives each swap from CoinGecko itself (the client only names
 * transactions), so nobody can feed the analysis made-up trades.
 */
export async function POST(req: Request) {
  if (!rateLimit(clientIp(req), "analyze", 40, 40)) return tooMany();
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request", code: "bad_request" }, { status: 400 });
  const { wallet, fromSec, toSec, txs } = parsed.data;
  const now = Math.floor(Date.now() / 1000);
  if (toSec > now + 60 || toSec - fromSec > 30 * 86_400 || fromSec >= toSec)
    return NextResponse.json({ error: "Invalid window", code: "bad_window" }, { status: 400 });
  try {
    const { swaps } = await loadSwaps(wallet, fromSec, toSec);
    const want = new Set(txs);
    const selected = swaps.filter((s) => want.has(s.txHash));
    const solUsd = medianSolUsd(swaps);
    const results = await Promise.all(selected.map((s) => analyzeSwap(s, wallet, solUsd)));
    const missing = txs.filter((t) => !selected.some((s) => s.txHash === t));
    return NextResponse.json({ results, missing });
  } catch (err) {
    return errorResponse(err);
  }
}
