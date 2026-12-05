import { createHmac, timingSafeEqual } from "node:crypto";
import { base64urlnopad } from "@scure/base";

/**
 * Compact HMAC-SHA256 signed tokens for cookies: `base64url(json).base64url(mac)`.
 * Server-side only (uses node:crypto); kept free of `server-only` so unit tests can import it.
 */
const enc = new TextEncoder();
const dec = new TextDecoder();

function mac(data: string, secret: string, purpose: string): Uint8Array {
  return new Uint8Array(createHmac("sha256", secret).update(`${purpose}\n${data}`).digest());
}

export function signToken(payload: object, secret: string, purpose: string): string {
  const body = base64urlnopad.encode(enc.encode(JSON.stringify(payload)));
  return `${body}.${base64urlnopad.encode(mac(body, secret, purpose))}`;
}

/** Returns the payload if the MAC is valid and `exp` (unix ms) is in the future; otherwise null. */
export function verifyToken<T extends { exp: number }>(token: string | undefined | null, secret: string, purpose: string, now = Date.now()): T | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  let given: Uint8Array;
  try {
    given = base64urlnopad.decode(sig);
  } catch {
    return null;
  }
  const expected = mac(body, secret, purpose);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(dec.decode(base64urlnopad.decode(body))) as T;
    if (typeof payload?.exp !== "number" || payload.exp <= now) return null;
    return payload;
  } catch {
    return null;
  }
}
