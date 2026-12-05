import { ed25519 } from "@noble/curves/ed25519.js";
import { base58 } from "@scure/base";
import { describe, expect, it } from "vitest";
import { buildSiwsMessage, type SiwsFields } from "@/lib/siws/message";
import { verifySiws } from "@/lib/siws/verify";

const NOW = Date.parse("2026-12-05T12:00:00.000Z");
const secretKey = ed25519.utils.randomSecretKey();
const address = base58.encode(ed25519.getPublicKey(secretKey));
const other = base58.encode(ed25519.getPublicKey(ed25519.utils.randomSecretKey()));

function signed(overrides: Partial<SiwsFields> = {}, key = secretKey) {
  const fields: SiwsFields = {
    domain: "localhost:3000",
    address,
    statement: "Sign in to Fill Report.",
    uri: "http://localhost:3000",
    version: "1",
    chainId: "mainnet",
    nonce: "Nonce12345",
    issuedAt: new Date(NOW - 60_000).toISOString(),
    ...overrides,
  };
  const signedMessage = new TextEncoder().encode(buildSiwsMessage(fields));
  return { signedMessage, signature: ed25519.sign(signedMessage, key) };
}

const base = { address, expectedDomain: "localhost:3000", expectedNonce: "Nonce12345", now: NOW };

describe("verifySiws", () => {
  it("accepts a valid signature", () => {
    const r = verifySiws({ ...base, ...signed() });
    expect(r).toMatchObject({ ok: true, address });
  });

  it("is case-insensitive on domain", () => {
    expect(verifySiws({ ...base, expectedDomain: "LOCALHOST:3000", ...signed() }).ok).toBe(true);
  });

  it("rejects the wrong domain", () => {
    expect(verifySiws({ ...base, ...signed({ domain: "evil.example" }) })).toEqual({ ok: false, reason: "domain_mismatch" });
  });

  it("rejects the wrong nonce", () => {
    expect(verifySiws({ ...base, ...signed({ nonce: "Different99" }) })).toEqual({ ok: false, reason: "nonce_mismatch" });
  });

  it("rejects a missing nonce", () => {
    expect(verifySiws({ ...base, ...signed({ nonce: undefined }) })).toEqual({ ok: false, reason: "nonce_mismatch" });
  });

  it("rejects an issued-at older than 10 minutes", () => {
    expect(verifySiws({ ...base, ...signed({ issuedAt: new Date(NOW - 11 * 60_000).toISOString() }) })).toEqual({ ok: false, reason: "expired" });
  });

  it("rejects an issued-at in the future", () => {
    expect(verifySiws({ ...base, ...signed({ issuedAt: new Date(NOW + 5 * 60_000).toISOString() }) })).toEqual({ ok: false, reason: "not_yet_valid" });
  });

  it("rejects a past expiration time", () => {
    expect(verifySiws({ ...base, ...signed({ expirationTime: new Date(NOW - 1000).toISOString() }) })).toEqual({ ok: false, reason: "expired" });
  });

  it("rejects a message for a different address than claimed", () => {
    // Message names `other` but is signed by `address`'s key and claimed as `address`.
    expect(verifySiws({ ...base, ...signed({ address: other }) })).toEqual({ ok: false, reason: "address_mismatch" });
  });

  it("rejects a signature from a different key", () => {
    const otherKey = ed25519.utils.randomSecretKey();
    expect(verifySiws({ ...base, ...signed({}, otherKey) })).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("rejects a tampered message", () => {
    const s = signed();
    const tampered = new TextEncoder().encode(new TextDecoder().decode(s.signedMessage).replace("Nonce12345", "Nonce12346"));
    expect(verifySiws({ ...base, expectedNonce: "Nonce12346", signedMessage: tampered, signature: s.signature })).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("rejects garbage", () => {
    expect(verifySiws({ ...base, signedMessage: new Uint8Array([0xff, 0xfe]), signature: new Uint8Array(64) }).ok).toBe(false);
    expect(verifySiws({ ...base, address: "nope", ...signed() })).toEqual({ ok: false, reason: "bad_address" });
    expect(verifySiws({ ...base, ...signed(), signature: new Uint8Array(10) })).toEqual({ ok: false, reason: "bad_signature" });
  });
});
