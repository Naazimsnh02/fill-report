/**
 * Run the full Fill Report pipeline outside Next.js, using exactly the same
 * server modules as the API routes. Used to generate demo snapshots and test
 * fixtures, and to debug the methodology on real wallets.
 *
 *   node --conditions=react-server --env-file=.env --import tsx scripts/run-report.ts <wallet> [days=7] [--out=path.json] [--max=N]
 *
 * Prints a summary. Never prints API keys.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { analyzeSwap } from "@/lib/server/analyze";
import { buildSwapsPayload } from "@/lib/server/report";
import { summarise, recommend } from "@/lib/core/report";
import type { SwapAnalysis } from "@/lib/core/types";

async function main() {
  const args = process.argv.slice(2);
  const wallet = args[0];
  if (!wallet) throw new Error("usage: run-report.ts <wallet> [days] [--out=file] [--max=N] [--snapshot]");
  const days = Number(args.find((a) => /^\d+$/.test(a) && a !== wallet) ?? 7);
  const snapshot = args.includes("--snapshot");
  const out = args.find((a) => a.startsWith("--out="))?.slice(6) ?? (snapshot ? `public/snapshots/${wallet}-${days}.json` : undefined);
  const max = Number(args.find((a) => a.startsWith("--max="))?.slice(6) ?? Infinity);

  const t0 = Date.now();
  const payload = await buildSwapsPayload(wallet, days);
  if (Number.isFinite(max)) payload.swaps = payload.swaps.slice(0, max);
  console.error(`swaps: ${payload.swaps.length} analysed of ${payload.swapsFound} (trades ${payload.totalTradesSeen}, truncated=${payload.truncated}) bot=${payload.botReasons.join("; ") || "no"}`);

  const rows: SwapAnalysis[] = [];
  let i = 0;
  const worker = async () => {
    while (i < payload.swaps.length) {
      const s = payload.swaps[i++];
      rows.push(await analyzeSwap(s, wallet, payload.solUsdFallback));
      if (rows.length % 10 === 0) process.stderr.write(`${rows.length} `);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  const order = new Map(payload.swaps.map((s, k) => [s.txHash, k]));
  rows.sort((a, b) => (order.get(a.swap.txHash) ?? 0) - (order.get(b.swap.txHash) ?? 0));

  const summary = summarise(rows);
  const recs = recommend(rows);
  console.error(`\ndone in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  console.log(
    JSON.stringify(
      {
        total: summary.totalUsd.toFixed(4),
        band: summary.bandUsd.toFixed(4),
        breakdown: Object.fromEntries(Object.entries(summary.breakdown).map(([k, v]) => [k, Number(v.toFixed(4))])),
        included: `${summary.swapsIncluded}/${summary.swapsAnalysed}`,
        volume: summary.volumeUsd.toFixed(2),
        bpsOfVolume: summary.costBpsOfVolume,
        median: summary.medianCostBps,
        p90: summary.p90CostBps,
        sandwiches: summary.sandwiches,
        reconciled: `${summary.reconciled}/${summary.feesAvailable} (residual ${summary.withResidual})`,
        confidence: summary.confidence,
        recs: recs.map((r) => r.title),
      },
      null,
      2,
    ),
  );
  const reasons = new Map<string, number>();
  for (const r of rows) for (const x of r.exclusionReasons) reasons.set(x.replace(/\d+/g, "N"), (reasons.get(x.replace(/\d+/g, "N")) ?? 0) + 1);
  console.log("exclusion reasons:", Object.fromEntries(reasons));

  if (out) {
    mkdirSync(dirname(out), { recursive: true });
    const generatedAt = Math.floor(Date.now() / 1000);
    // Snapshots drop payload.swaps: every row already carries its swap, and the client rebuilds the list.
    const body = snapshot ? { version: 1, generatedAt, payload: { ...payload, swaps: [] }, rows } : { generatedAt, payload, rows };
    writeFileSync(out, JSON.stringify(body));
    console.error(`wrote ${out}`);
  }
}

main().catch((e) => {
  console.error("failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
