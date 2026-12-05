import "server-only";

/**
 * Two-tier cache for upstream responses:
 *  1. in-memory LRU per server instance (Fluid compute reuses instances)
 *  2. Vercel Runtime Cache, shared across instances in a region (no-op locally)
 * Plus in-flight de-duplication so concurrent identical requests share one call.
 *
 * TTLs are chosen per data type by callers (see `TTL`). Immutable history
 * (closed candles, trades in a past window, confirmed transactions) is cached for days.
 */
export const TTL = {
  immutable: 60 * 60 * 24 * 7,
  pools: 60 * 60,
  walletTrades: 60 * 10, // windows are explicit (from/to fixed at report start)
  short: 30,
} as const;

interface Entry {
  value: unknown;
  expires: number;
}

const MAX_ENTRIES = 5000;
const memory = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();

type RuntimeCacheLike = {
  get(key: string): Promise<unknown | null>;
  set(key: string, value: unknown, opts?: { ttl?: number; name?: string }): Promise<void>;
};
let runtime: RuntimeCacheLike | null | undefined;

async function runtimeCache(): Promise<RuntimeCacheLike | null> {
  if (runtime !== undefined) return runtime;
  runtime = null;
  if (process.env.VERCEL) {
    try {
      const mod = await import("@vercel/functions");
      runtime = mod.getCache({ namespace: "fill-report-v1" });
    } catch {
      runtime = null;
    }
  }
  return runtime;
}

function memGet(key: string): unknown | undefined {
  const e = memory.get(key);
  if (!e) return undefined;
  if (e.expires < Date.now()) {
    memory.delete(key);
    return undefined;
  }
  // refresh LRU position
  memory.delete(key);
  memory.set(key, e);
  return e.value;
}

function memSet(key: string, value: unknown, ttlSeconds: number) {
  memory.set(key, { value, expires: Date.now() + ttlSeconds * 1000 });
  while (memory.size > MAX_ENTRIES) {
    const oldest = memory.keys().next().value;
    if (oldest === undefined) break;
    memory.delete(oldest);
  }
}

export async function cached<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
  const hit = memGet(key);
  if (hit !== undefined) return hit as T;

  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;

  const p = (async () => {
    const rc = await runtimeCache();
    if (rc) {
      try {
        const v = await rc.get(key);
        if (v !== null && v !== undefined) {
          memSet(key, v, ttlSeconds);
          return v as T;
        }
      } catch {
        /* runtime cache is best-effort */
      }
    }
    const value = await load();
    memSet(key, value, ttlSeconds);
    if (rc) rc.set(key, value, { ttl: ttlSeconds, name: key.split(":")[0] }).catch(() => {});
    return value;
  })();

  inflight.set(key, p);
  try {
    return await p;
  } finally {
    inflight.delete(key);
  }
}
