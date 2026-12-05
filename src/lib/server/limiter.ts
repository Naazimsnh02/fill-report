/**
 * Tiny concurrency limiter + minimum spacing between task starts.
 * Shared per upstream (CoinGecko, Helius) within one server instance.
 */
export function createLimiter(maxConcurrent: number, minIntervalMs = 0) {
  let active = 0;
  let lastStart = 0;
  const queue: Array<() => void> = [];

  const pump = () => {
    if (active >= maxConcurrent || queue.length === 0) return;
    const wait = Math.max(0, lastStart + minIntervalMs - Date.now());
    if (wait > 0) {
      setTimeout(pump, wait);
      return;
    }
    const next = queue.shift()!;
    active++;
    lastStart = Date.now();
    next();
    pump();
  };

  return function limit<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      queue.push(() => {
        task()
          .then(resolve, reject)
          .finally(() => {
            active--;
            pump();
          });
      });
      pump();
    });
  };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
