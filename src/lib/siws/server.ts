import "server-only";
import { randomBytes } from "node:crypto";
import { base58 } from "@scure/base";
import { sessionSecret } from "@/lib/server/env";
import { signToken, verifyToken } from "./token";
import { SIWS_MAX_AGE_MS } from "./verify";

export const NONCE_COOKIE = "fr_siws_nonce";
export const SESSION_COOKIE = "fr_session";
export const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

interface NoncePayload {
  nonce: string;
  issuedAt: string;
  exp: number;
}
export interface SessionPayload {
  address: string;
  iat: number;
  exp: number;
}

export function newNonce(): string {
  // 16 random bytes, base58: alphanumeric as EIP-4361 requires (>= 8 chars).
  return base58.encode(new Uint8Array(randomBytes(16)));
}

export function signNonceCookie(nonce: string, issuedAt: string, now = Date.now()): string {
  return signToken({ nonce, issuedAt, exp: now + SIWS_MAX_AGE_MS } satisfies NoncePayload, sessionSecret(), "siws-nonce");
}
export function readNonceCookie(value: string | undefined): NoncePayload | null {
  return verifyToken<NoncePayload>(value, sessionSecret(), "siws-nonce");
}

export function signSessionCookie(address: string, now = Date.now()): string {
  return signToken({ address, iat: now, exp: now + SESSION_TTL_MS } satisfies SessionPayload, sessionSecret(), "siws-session");
}
export function readSessionCookie(value: string | undefined): SessionPayload | null {
  return verifyToken<SessionPayload>(value, sessionSecret(), "siws-session");
}

/** Host the browser used (what the wallet puts in the SIWS `domain`). */
export function requestHost(req: Request): string {
  const fwd = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  return (fwd || req.headers.get("host") || new URL(req.url).host).toLowerCase();
}

export function requestOrigin(req: Request): string {
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || new URL(req.url).protocol.replace(":", "");
  return `${proto}://${requestHost(req)}`;
}

/** Secure cookies everywhere except plain-http local development. */
export function cookieSecure(req: Request): boolean {
  return requestOrigin(req).startsWith("https://") || process.env.NODE_ENV === "production";
}
