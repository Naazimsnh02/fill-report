import "server-only";
import { z } from "zod";

/**
 * Server-only environment. Never import this from client components: the
 * `server-only` import makes the build fail if that happens. Values are read
 * lazily so a missing key only breaks the feature that needs it.
 */
const schema = z.object({
  COINGECKO_API_BASE_URL: z.string().url().default("https://pro-api.coingecko.com/api/v3"),
  COINGECKO_PRO_API_KEY: z.string().min(1, "COINGECKO_PRO_API_KEY is not set"),
  HELIUS_API_KEY: z.string().min(1, "HELIUS_API_KEY is not set"),
  JUPITER_API_KEY: z.string().optional(),
  SESSION_SECRET: z.string().min(32).optional(),
});

type Env = z.infer<typeof schema>;
let cached: Env | null = null;

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    // Report which variable is wrong, never its value.
    const names = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new ConfigError(`Server misconfigured: check ${names} in .env`);
  }
  cached = parsed.data;
  return cached;
}

/** Helius keys only work inside the RPC URL, so this URL must never leave the server. */
export function heliusRpcUrl(): string {
  return `https://mainnet.helius-rpc.com/?api-key=${env().HELIUS_API_KEY}`;
}

/**
 * HMAC secret for SIWS sessions and share links. Falls back to a key derived
 * from the other secrets so local dev works without extra setup; production
 * should set SESSION_SECRET explicitly.
 */
export function sessionSecret(): string {
  const e = env();
  return e.SESSION_SECRET ?? `fallback:${e.COINGECKO_PRO_API_KEY}:${e.HELIUS_API_KEY}`;
}
