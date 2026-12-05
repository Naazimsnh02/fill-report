import { NextResponse } from "next/server";
import { cookieSecure, SESSION_COOKIE } from "@/lib/siws/server";

/** POST /api/siws/logout → clear the session cookie. */
export async function POST(req: Request) {
  const res = NextResponse.json({ address: null }, { headers: { "cache-control": "no-store" } });
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, secure: cookieSecure(req), sameSite: "lax", path: "/", maxAge: 0 });
  return res;
}
