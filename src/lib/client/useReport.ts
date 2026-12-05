"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SwapAnalysis } from "@/lib/core/types";
import type { SwapsPayload } from "@/lib/server/report";

export type ReportStatus = "loading-swaps" | "analysing" | "done" | "error";

export interface ReportState {
  payload: SwapsPayload | null;
  rows: SwapAnalysis[];
  status: ReportStatus;
  progress: { done: number; total: number };
  error: { message: string; retryable?: boolean } | null;
  batchErrors: number;
  failedTxs: string[];
  /** Set when the report was loaded from a committed snapshot instead of computed live. */
  snapshotAt: number | null;
}

interface SnapshotFile {
  version: 1;
  generatedAt: number;
  payload: SwapsPayload;
  rows: SwapAnalysis[];
}

/** Swaps per analyse call. Small batches keep each serverless call short and show progress early. */
const BATCH = 6;
/** Batches in flight at once. Upstream limiters are per instance, so keep this low. */
const PARALLEL = 2;

class HttpError extends Error {
  constructor(
    message: string,
    public status: number,
    public retryable: boolean,
  ) {
    super(message);
  }
}

async function getJson<T>(url: string, init: RequestInit, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { ...init, signal });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const b = body as { error?: string; retryable?: boolean };
    throw new HttpError(b.error ?? `Request failed (${res.status})`, res.status, b.retryable ?? res.status >= 500);
  }
  return body as T;
}

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new DOMException("aborted", "AbortError"));
    });
  });

/**
 * Orchestrates a report in the browser: loads the wallet's swaps once (fixed
 * window), then asks the server to analyse them in small batches so rows
 * appear progressively and no single serverless call runs long. Failed
 * batches retry with backoff; if they still fail, the report shows partial
 * results and says so.
 */
export function useReport(wallet: string, days: number, snapshot = false): ReportState & { retry: () => void } {
  const [state, setState] = useState<ReportState>({
    payload: null,
    rows: [],
    status: "loading-swaps",
    progress: { done: 0, total: 0 },
    error: null,
    batchErrors: 0,
    failedTxs: [],
    snapshotAt: null,
  });
  const [attempt, setAttempt] = useState(0);
  const ctrlRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    const { signal } = ctrl;

    (async () => {
      setState({ payload: null, rows: [], status: "loading-swaps", progress: { done: 0, total: 0 }, error: null, batchErrors: 0, failedTxs: [], snapshotAt: null });
      if (snapshot) {
        try {
          const snap = await getJson<SnapshotFile>(`/snapshots/${wallet}-${days}.json`, {}, signal);
          const payload = { ...snap.payload, swaps: snap.rows.map((r) => r.swap) };
          const n = snap.rows.length;
          setState((s) => ({ ...s, payload, rows: snap.rows, status: "done", progress: { done: n, total: n }, snapshotAt: snap.generatedAt }));
        } catch (err) {
          if (signal.aborted) return;
          const e = err as HttpError;
          setState((s) => ({
            ...s,
            status: "error",
            error: { message: e.status === 404 ? "No saved snapshot for this wallet and window. Run it live instead." : e.message, retryable: false },
          }));
        }
        return;
      }
      let payload: SwapsPayload;
      try {
        payload = await getJson<SwapsPayload>(`/api/report/swaps?wallet=${encodeURIComponent(wallet)}&days=${days}`, {}, signal);
      } catch (err) {
        if (signal.aborted) return;
        const e = err as HttpError;
        setState((s) => ({ ...s, status: "error", error: { message: e.message, retryable: e.retryable } }));
        return;
      }
      const total = payload.swaps.length;
      setState((s) => ({ ...s, payload, status: total ? "analysing" : "done", progress: { done: 0, total } }));
      if (!total) return;

      const order = new Map(payload.swaps.map((sw, i) => [sw.txHash, i]));
      const batches: string[][] = [];
      for (let i = 0; i < total; i += BATCH) batches.push(payload.swaps.slice(i, i + BATCH).map((s) => s.txHash));

      const runBatch = async (txs: string[]) => {
        for (let tries = 0; tries < 3; tries++) {
          try {
            const res = await getJson<{ results: SwapAnalysis[]; missing: string[] }>(
              "/api/report/analyze",
              {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ wallet, fromSec: payload.fromSec, toSec: payload.toSec, txs }),
              },
              signal,
            );
            setState((s) => {
              const rows = [...s.rows, ...res.results].sort((a, b) => (order.get(a.swap.txHash) ?? 0) - (order.get(b.swap.txHash) ?? 0));
              return { ...s, rows, progress: { done: s.progress.done + txs.length, total } };
            });
            return;
          } catch (err) {
            if (signal.aborted) throw err;
            const e = err as HttpError;
            if (!e.retryable || tries === 2) {
              setState((s) => ({
                ...s,
                batchErrors: s.batchErrors + 1,
                failedTxs: [...s.failedTxs, ...txs],
                progress: { done: s.progress.done + txs.length, total },
              }));
              return;
            }
            await wait(1500 * 2 ** tries + (e.status === 429 ? 5000 : 0), signal);
          }
        }
      };

      let next = 0;
      const worker = async () => {
        while (next < batches.length && !signal.aborted) {
          const b = batches[next++];
          await runBatch(b);
        }
      };
      try {
        await Promise.all(Array.from({ length: PARALLEL }, worker));
      } catch {
        return; // aborted
      }
      if (!signal.aborted) setState((s) => ({ ...s, status: "done" }));
    })();

    return () => ctrl.abort();
  }, [wallet, days, snapshot, attempt]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  return { ...state, retry };
}
