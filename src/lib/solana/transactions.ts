import "server-only";
import { cached, TTL } from "@/lib/server/cache";
import { rpcCall } from "@/lib/solana/rpc";
import { parseTransactionCosts, type RawTransactionResult, type TxCosts } from "@/lib/solana/fees";

/**
 * Fetch confirmed transactions and turn them into per-wallet cost breakdowns.
 *
 * - `maxSupportedTransactionVersion: 1` is required: mainnet already carries v1
 *   (SIMD-0385) transactions, and a lower ceiling fails with -32015.
 * - Only successful lookups of a confirmed transaction are cached (immutable TTL).
 *   A null result (not found yet / pruned) is NOT cached, so a retry can succeed.
 * - The raw transaction is cached without logMessages, keyed only by signature,
 *   and parsed per wallet on every call (parsing is cheap and pure).
 */

const GET_TX_CONFIG = {
  encoding: "jsonParsed",
  maxSupportedTransactionVersion: 1,
  commitment: "confirmed",
} as const;

class NotFound extends Error {}

async function getRawTransaction(signature: string): Promise<RawTransactionResult | null> {
  try {
    return await cached(`tx:v1:${signature}`, TTL.immutable, async () => {
      const r = await rpcCall<(RawTransactionResult & { meta: { logMessages?: unknown } | null }) | null>("getTransaction", [
        signature,
        GET_TX_CONFIG,
      ]);
      // Throwing here keeps the null out of the cache (cached() only stores resolved values).
      if (!r || !r.meta) throw new NotFound();
      delete r.meta.logMessages;
      return r as RawTransactionResult;
    });
  } catch (err) {
    if (err instanceof NotFound) return null;
    throw err;
  }
}

/** Cost breakdown of one transaction for `wallet`, or null if the RPC does not have it (yet). */
export async function getTransactionCosts(signature: string, wallet: string): Promise<TxCosts | null> {
  const raw = await getRawTransaction(signature);
  return raw ? parseTransactionCosts(raw, wallet) : null;
}

export interface TxCostsResult {
  signature: string;
  costs: TxCosts | null;
  /** Set when the lookup or parse failed; `costs` is then null and must be shown as unavailable, not as zero. */
  error: string | null;
}

/**
 * Batch helper. Requests go through the shared RPC limiter in rpcCall, so this
 * fans out safely. Results keep the input order, and duplicates are fetched once.
 */
export async function getTransactionCostsMany(signatures: string[], wallet: string): Promise<TxCostsResult[]> {
  const unique = [...new Set(signatures)];
  const settled = await Promise.allSettled(unique.map((s) => getTransactionCosts(s, wallet)));
  const bySig = new Map<string, TxCostsResult>();
  unique.forEach((signature, i) => {
    const r = settled[i];
    bySig.set(
      signature,
      r.status === "fulfilled"
        ? { signature, costs: r.value, error: r.value ? null : "transaction not found" }
        : { signature, costs: null, error: r.reason instanceof Error ? r.reason.message : "lookup failed" },
    );
  });
  return signatures.map((s) => bySig.get(s)!);
}
