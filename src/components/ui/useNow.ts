"use client";

import { startTransition, useEffect, useState } from "react";

/**
 * Current time in unix seconds, read only after mount (never during render) so
 * prerendered HTML stays deterministic. Returns null on the server and first paint.
 */
export function useNow(intervalMs = 30_000): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => startTransition(() => setNow(Math.floor(Date.now() / 1000)));
    tick();
    const id = setInterval(tick, intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
