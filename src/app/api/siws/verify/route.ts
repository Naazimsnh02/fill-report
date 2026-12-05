import { base64 } from "@scure/base";
import { NextResponse } from "next/server";
import { z } from "zod";
import { isSolanaAddress } from "@/lib/core/address";
import { errorResponse, tooMany } from "@/lib/server/errors";
import { clientIp, rateLimit } from "@/lib/server/ratelimit";
import {
  cookieSecure,
  NONCE_COOKIE,
  readNonceCookie,
  requestHost,
  SESSION_COOKIE,
  SESSION_TTL_MS,
  signSessionCookie,
} from "@/lib/siws/server";
import { SIWS_REASON_TEXT, verifySiws } from "@/lib/siws/verify";

const b64 = z.string().min(1).max(4096).regex(/^[A-Za-z0-9+/]+={0,2}$/, "must be base64");
const bodySchema = z.object({
  address: z.string().refine(isSolanaAddress, "must be a Solana address"),
  signedMessage: b64,
  signature: b64,
});

function readCookie(req: Request, name: string): string | undefined {
  const raw = req.headers.get("cookie");
  if (!raw) return undefined;
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

/** POST /api/siws/verify → verify a SIWS signature and start a 24h session (httpOnly signed cookie). */
export async function POST(req: Request) {
  if (!rateLimit(clientIp(req), "siws-verify", 10, 10)) return tooMany();
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON.", code: "bad_request" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: "Invalid sign-in payload.", code: "bad_request" }, { status: 400 });

  try {
    const pinned = readNonceCookie(readCookie(req, NONCE_COOKIE));
    if (!pinned) {
      return NextResponse.json({ error: SIWS_REASON_TEXT.nonce_mismatch, code: "nonce_mismatch" }, { status: 401 });
    }
    let signedMessage: Uint8Array;
    let signature: Uint8Array;
    try {
      signedMessage = base64.decode(parsed.data.signedMessage);
      signature = base64.decode(parsed.data.signature);
    } catch {
      return NextResponse.json({ error: "Invalid base64.", code: "bad_request" }, { status: 400 });
    }
    const result = verifySiws({
      address: parsed.data.address,
      signedMessage,
      signature,
      expectedDomain: requestHost(req),
      expectedNonce: pinned.nonce,
    });
    const secure = cookieSecure(req);
    if (!result.ok) {
      return NextResponse.json({ error: SIWS_REASON_TEXT[result.reason], code: result.reason }, { status: 401 });
    }
    const res = NextResponse.json({ address: result.address, verified: true }, { headers: { "cache-control": "no-store" } });
    // Single use: burn the nonce.
    res.cookies.set(NONCE_COOKIE, "", { httpOnly: true, secure, sameSite: "strict", path: "/api/siws", maxAge: 0 });
    res.cookies.set(SESSION_COOKIE, signSessionCookie(result.address), {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL_MS / 1000,
    });
    return res;
  } catch (err) {
    return errorResponse(err);
  }
}
