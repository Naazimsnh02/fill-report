import { base64urlnopad } from "@scure/base";
import { describe, expect, it } from "vitest";
import { signToken, verifyToken } from "@/lib/siws/token";

const SECRET = "test-secret-that-is-at-least-32-characters";

describe("HMAC cookie tokens", () => {
  const now = 1_000_000;
  const token = signToken({ address: "abc", exp: now + 60_000 }, SECRET, "siws-session");

  it("verifies an untampered token", () => {
    expect(verifyToken(token, SECRET, "siws-session", now)).toEqual({ address: "abc", exp: now + 60_000 });
  });

  it("rejects a tampered payload", () => {
    const [, sig] = token.split(".");
    const forged = base64urlnopad.encode(new TextEncoder().encode(JSON.stringify({ address: "attacker", exp: now + 60_000 })));
    expect(verifyToken(`${forged}.${sig}`, SECRET, "siws-session", now)).toBeNull();
  });

  it("rejects a tampered signature", () => {
    const [body, sig] = token.split(".");
    const flipped = sig.slice(0, -2) + (sig.endsWith("AA") ? "BB" : "AA");
    expect(verifyToken(`${body}.${flipped}`, SECRET, "siws-session", now)).toBeNull();
  });

  it("rejects the wrong secret or purpose", () => {
    expect(verifyToken(token, SECRET + "x", "siws-session", now)).toBeNull();
    expect(verifyToken(token, SECRET, "siws-nonce", now)).toBeNull();
  });

  it("rejects an expired token", () => {
    expect(verifyToken(token, SECRET, "siws-session", now + 60_001)).toBeNull();
  });

  it("rejects malformed input", () => {
    for (const t of [undefined, null, "", "a", "a.b.c", "!!!.???"]) expect(verifyToken(t, SECRET, "siws-session", now)).toBeNull();
  });
});
