/** Minimal CoinGecko fetcher for offline scripts (reads the key from .env via `node --env-file`). Never prints the key. */
export async function cg<T = any>(path: string, params: Record<string, string | number | boolean> = {}): Promise<T> {
  const base = process.env.COINGECKO_API_BASE_URL ?? "https://pro-api.coingecko.com/api/v3";
  const key = process.env.COINGECKO_PRO_API_KEY;
  if (!key) throw new Error("COINGECKO_PRO_API_KEY missing (run with node --env-file=.env)");
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  for (let i = 0; i < 4; i++) {
    const res = await fetch(`${base}${path}${qs.size ? "?" + qs : ""}`, { headers: { "x-cg-pro-api-key": key } });
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
      continue;
    }
    if (!res.ok) throw new Error(`CG ${res.status} on ${path.split("?")[0]}: ${(await res.text()).slice(0, 200)}`);
    return res.json() as Promise<T>;
  }
  throw new Error("CG retries exhausted");
}
