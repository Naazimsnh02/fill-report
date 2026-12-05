import { describe, expect, it } from "vitest";
import { buildSiwsMessage, parseSiwsMessage, type SiwsFields } from "@/lib/siws/message";

const ADDR = "4XBqViD1XYF1qHrErrsXBzDrCapvP9fEFX4LPjXZi9YU";

describe("SIWS message", () => {
  it("roundtrips every field", () => {
    const f: SiwsFields = {
      domain: "fill.report",
      address: ADDR,
      statement: "Sign in to Fill Report.",
      uri: "https://fill.report",
      version: "1",
      chainId: "mainnet",
      nonce: "abc12345XYZ",
      issuedAt: "2026-12-05T12:00:00.000Z",
      expirationTime: "2026-12-05T12:10:00.000Z",
      notBefore: "2026-12-05T11:59:00.000Z",
      requestId: "req-1",
      resources: ["https://fill.report/a", "https://fill.report/b"],
    };
    expect(parseSiwsMessage(buildSiwsMessage(f))).toEqual(f);
  });

  it("matches the wallet-standard text layout", () => {
    const text = buildSiwsMessage({ domain: "localhost:3000", address: ADDR, statement: "Hi", nonce: "n0nce123", issuedAt: "2026-01-01T00:00:00Z" });
    expect(text).toBe(
      `localhost:3000 wants you to sign in with your Solana account:\n${ADDR}\n\nHi\n\nNonce: n0nce123\nIssued At: 2026-01-01T00:00:00Z`,
    );
  });

  it("roundtrips without a statement", () => {
    const f: SiwsFields = { domain: "localhost:3000", address: ADDR, nonce: "n0nce123", issuedAt: "2026-01-01T00:00:00Z" };
    expect(parseSiwsMessage(buildSiwsMessage(f))).toEqual(f);
  });

  it("rejects malformed messages", () => {
    expect(parseSiwsMessage("hello")).toBeNull();
    expect(parseSiwsMessage(`x wants you to sign in with your Solana account:\nnot-an-address`)).toBeNull();
    const dup = `${buildSiwsMessage({ domain: "a.b", address: ADDR, nonce: "n1n1n1n1" })}\nNonce: other123`;
    expect(parseSiwsMessage(dup)).toBeNull();
    const unknown = `${buildSiwsMessage({ domain: "a.b", address: ADDR, nonce: "n1n1n1n1" })}\nEvil: field`;
    expect(parseSiwsMessage(unknown)).toBeNull();
  });
});
