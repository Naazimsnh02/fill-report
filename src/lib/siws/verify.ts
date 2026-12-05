import { ed25519 } from "@noble/curves/ed25519.js";
import { base58 } from "@scure/base";
import { parseSiwsMessage, type SiwsFields } from "./message";

export const SIWS_MAX_AGE_MS = 10 * 60 * 1000;
/** Allow a little clock skew for wallets whose clock runs ahead. */
const FUTURE_SKEW_MS = 60 * 1000;

export type SiwsVerifyResult =
  | { ok: true; address: string; fields: SiwsFields }
  | { ok: false; reason: "bad_message" | "bad_signature" | "address_mismatch" | "domain_mismatch" | "nonce_mismatch" | "expired" | "not_yet_valid" | "bad_address" };

export interface SiwsVerifyInput {
  /** Address the client claims (the connected account). */
  address: string;
  signedMessage: Uint8Array;
  signature: Uint8Array;
  expectedDomain: string;
  expectedNonce: string;
  now?: number;
}

/** Pure SIWS verification: ed25519 signature + message fields. */
export function verifySiws(input: SiwsVerifyInput): SiwsVerifyResult {
  const now = input.now ?? Date.now();
  let pubkey: Uint8Array;
  try {
    pubkey = base58.decode(input.address);
  } catch {
    return { ok: false, reason: "bad_address" };
  }
  if (pubkey.length !== 32) return { ok: false, reason: "bad_address" };
  if (input.signature.length !== 64) return { ok: false, reason: "bad_signature" };

  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(input.signedMessage);
  } catch {
    return { ok: false, reason: "bad_message" };
  }
  const fields = parseSiwsMessage(text);
  if (!fields) return { ok: false, reason: "bad_message" };

  let valid = false;
  try {
    valid = ed25519.verify(input.signature, input.signedMessage, pubkey);
  } catch {
    valid = false;
  }
  if (!valid) return { ok: false, reason: "bad_signature" };

  if (fields.address !== input.address) return { ok: false, reason: "address_mismatch" };
  if (fields.domain.toLowerCase() !== input.expectedDomain.toLowerCase()) return { ok: false, reason: "domain_mismatch" };
  if (!fields.nonce || fields.nonce !== input.expectedNonce) return { ok: false, reason: "nonce_mismatch" };

  const issued = fields.issuedAt ? Date.parse(fields.issuedAt) : NaN;
  if (!Number.isFinite(issued) || now - issued > SIWS_MAX_AGE_MS) return { ok: false, reason: "expired" };
  if (issued - now > FUTURE_SKEW_MS) return { ok: false, reason: "not_yet_valid" };
  if (fields.expirationTime) {
    const exp = Date.parse(fields.expirationTime);
    if (!Number.isFinite(exp) || exp <= now) return { ok: false, reason: "expired" };
  }
  if (fields.notBefore) {
    const nb = Date.parse(fields.notBefore);
    if (!Number.isFinite(nb) || nb - now > FUTURE_SKEW_MS) return { ok: false, reason: "not_yet_valid" };
  }
  return { ok: true, address: fields.address, fields };
}

export const SIWS_REASON_TEXT: Record<Exclude<SiwsVerifyResult, { ok: true }>["reason"], string> = {
  bad_message: "The signed message isn't a valid Sign-In With Solana message.",
  bad_signature: "The signature doesn't match the message and address.",
  address_mismatch: "The signed message is for a different address.",
  domain_mismatch: "The message was signed for a different website.",
  nonce_mismatch: "The sign-in challenge expired or was already used. Try again.",
  expired: "The sign-in request is too old. Try again.",
  not_yet_valid: "The sign-in request isn't valid yet. Check your device clock.",
  bad_address: "That isn't a valid Solana address.",
};
