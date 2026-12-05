import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isSolanaAddress } from "@/lib/core/address";
import { errorResponse, tooMany } from "@/lib/server/errors";
import { clientIp, rateLimit } from "@/lib/server/ratelimit";
import { buildShareCard, signShareCard } from "@/lib/server/share";
import { readSessionCookie, SESSION_COOKIE } from "@/lib/siws/server";

export const maxDuration = 300;

const body = z.object({ wallet: z.string().refine(isSolanaAddress), fromSec: z.number().int(), toSec: z.number().int() });

/**
 * POST /api/share { wallet, fromSec, toSec } → { url }.
 * Only the wallet's verified owner (Sign-In With Solana session) can create a share card,
 * and the server recomputes every number itself.
 */
export async function POST(req: Request) {
  if (!rateLimit(clientIp(req), "share", 5, 5)) return tooMany();
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request", code: "bad_request" }, { status: 400 });
  const { wallet, fromSec, toSec } = parsed.data;
  const session = readSessionCookie((await cookies()).get(SESSION_COOKIE)?.value);
  if (!session || session.address !== wallet)
    return NextResponse.json({ error: "Sign in with this wallet to share its report.", code: "not_owner" }, { status: 403 });
  if (toSec - fromSec > 30 * 86_400 || toSec > Date.now() / 1000 + 60 || fromSec >= toSec)
    return NextResponse.json({ error: "Invalid window", code: "bad_window" }, { status: 400 });
  try {
    const card = await buildShareCard(wallet, fromSec, toSec, { verifiedOwner: true });
    return NextResponse.json({ url: `/s/${signShareCard(card)}` });
  } catch (err) {
    return errorResponse(err);
  }
}
