import { NextResponse } from "next/server";
import { isSolanaAddress } from "@/lib/core/address";
import { errorResponse, tooMany } from "@/lib/server/errors";
import { clientIp, rateLimit } from "@/lib/server/ratelimit";
import { buildSwapsPayload } from "@/lib/server/report";

export const maxDuration = 60;

/** GET /api/report/swaps?wallet=…&days=7|30 → the wallet's swaps in a fixed window (CoinGecko wallet trades). */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const wallet = url.searchParams.get("wallet") ?? "";
  const days = Number(url.searchParams.get("days") ?? 7);
  if (!isSolanaAddress(wallet)) return NextResponse.json({ error: "That isn't a valid Solana address.", code: "bad_wallet" }, { status: 400 });
  if (days !== 7 && days !== 30) return NextResponse.json({ error: "days must be 7 or 30", code: "bad_days" }, { status: 400 });
  if (!rateLimit(clientIp(req), "swaps", 10, 10)) return tooMany();
  try {
    return NextResponse.json(await buildSwapsPayload(wallet, days));
  } catch (err) {
    return errorResponse(err);
  }
}
