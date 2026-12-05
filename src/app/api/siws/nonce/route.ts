import { NextResponse } from "next/server";
import { errorResponse, tooMany } from "@/lib/server/errors";
import { clientIp, rateLimit } from "@/lib/server/ratelimit";
import { SIWS_CHAIN_ID, SIWS_STATEMENT, SIWS_VERSION, type SiwsChallenge } from "@/lib/siws/constants";
import { cookieSecure, newNonce, NONCE_COOKIE, requestHost, requestOrigin, signNonceCookie } from "@/lib/siws/server";

/** GET /api/siws/nonce → a fresh SIWS challenge. The nonce is also pinned in a signed, httpOnly, 10-minute cookie. */
export async function GET(req: Request) {
  if (!rateLimit(clientIp(req), "siws", 20, 20)) return tooMany();
  try {
    const nonce = newNonce();
    const issuedAt = new Date().toISOString();
    const body: SiwsChallenge = {
      nonce,
      issuedAt,
      domain: requestHost(req),
      uri: requestOrigin(req),
      statement: SIWS_STATEMENT,
      version: SIWS_VERSION,
      chainId: SIWS_CHAIN_ID,
    };
    const res = NextResponse.json(body, { headers: { "cache-control": "no-store" } });
    res.cookies.set(NONCE_COOKIE, signNonceCookie(nonce, issuedAt), {
      httpOnly: true,
      secure: cookieSecure(req),
      sameSite: "strict",
      path: "/api/siws",
      maxAge: 600,
    });
    return res;
  } catch (err) {
    return errorResponse(err);
  }
}
