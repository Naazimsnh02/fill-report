import { cookies } from "next/headers";
import { connection, NextResponse } from "next/server";
import { errorResponse } from "@/lib/server/errors";
import { readSessionCookie, SESSION_COOKIE } from "@/lib/siws/server";

/** GET /api/siws/session → { address } for a valid session, else { address: null }. */
export async function GET() {
  await connection(); // per-request: reads the session cookie
  try {
    const store = await cookies();
    const session = readSessionCookie(store.get(SESSION_COOKIE)?.value);
    return NextResponse.json(
      session ? { address: session.address, expiresAt: new Date(session.exp).toISOString() } : { address: null },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (err) {
    return errorResponse(err);
  }
}
