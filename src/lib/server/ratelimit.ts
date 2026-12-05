import "server-only";

/**
 * Best-effort per-IP token bucket (per server instance). It stops one visitor
 * from burning the upstream API budget; it is not a security boundary.
 */
const buckets = new Map<string, { tokens: number; updated: number }>();

export function rateLimit(ip: string, name: string, capacity: number, refillPerMinute: number): boolean {
  const key = `${name}:${ip}`;
  const now = Date.now();
  const b = buckets.get(key) ?? { tokens: capacity, updated: now };
  b.tokens = Math.min(capacity, b.tokens + ((now - b.updated) / 60_000) * refillPerMinute);
  b.updated = now;
  if (b.tokens < 1) {
    buckets.set(key, b);
    return false;
  }
  b.tokens -= 1;
  buckets.set(key, b);
  if (buckets.size > 10_000) buckets.clear();
  return true;
}

export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd?.split(",")[0] ?? req.headers.get("x-real-ip") ?? "local").trim();
}
