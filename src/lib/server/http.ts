import { sleep } from "./limiter";

export class UpstreamError extends Error {
  constructor(
    public readonly upstream: string,
    public readonly status: number,
    message: string,
    public readonly retryable = false,
  ) {
    super(message);
    this.name = "UpstreamError";
  }
}

interface RetryOptions {
  upstream: string;
  attempts?: number;
  timeoutMs?: number;
}

/**
 * fetch with timeout and exponential backoff on 429/5xx/network errors.
 * Error messages never include the request URL, because URLs can carry keys
 * (Helius) and must not leak into logs or responses.
 */
export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  { upstream, attempts = 4, timeoutMs = 20_000 }: RetryOptions,
): Promise<Response> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: ctrl.signal, cache: "no-store" });
      if (res.status === 429 || res.status >= 500) {
        lastErr = new UpstreamError(upstream, res.status, `${upstream} returned ${res.status}`, true);
        const retryAfter = Number(res.headers.get("retry-after"));
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 400 * 2 ** i + Math.random() * 200);
        continue;
      }
      return res;
    } catch (err) {
      lastErr =
        err instanceof UpstreamError
          ? err
          : new UpstreamError(upstream, 0, `${upstream} request failed (${(err as Error).name})`, true);
      await sleep(400 * 2 ** i + Math.random() * 200);
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr instanceof Error ? lastErr : new UpstreamError(upstream, 0, `${upstream} unavailable`, true);
}
