import "server-only";
import { cached, TTL } from "@/lib/server/cache";
import { rpcCall } from "@/lib/solana/rpc";

/**
 * Fallback ordering source: the signatures of a slot, in block order.
 *
 * The main source for ordering is `transactionIndex` from getTransaction (see
 * fees.ts / transactions.ts), so this is used only when that field is missing.
 * Returns null on a skipped / unavailable slot or any RPC error. The caller
 * must then label ordering as "unverified" instead of guessing.
 * Only successful results are cached.
 */

class Unavailable extends Error {}

export async function getSlotSignatureOrder(slot: number): Promise<string[] | null> {
  if (!Number.isSafeInteger(slot) || slot < 0) return null;
  try {
    return await cached(`block-sigs:v1:${slot}`, TTL.immutable, async () => {
      const block = await rpcCall<{ signatures?: string[] } | null>("getBlock", [
        slot,
        { transactionDetails: "signatures", rewards: false, maxSupportedTransactionVersion: 1, commitment: "confirmed" },
      ]);
      if (!block || !Array.isArray(block.signatures)) throw new Unavailable();
      return block.signatures;
    });
  } catch {
    // Skipped slots (-32007/-32009), slots not yet confirmed (-32004), long-term storage misses, and network errors all mean "unknown order".
    return null;
  }
}
