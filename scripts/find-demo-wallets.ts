/**
 * Scan active Solana pools for same-signer sandwich patterns and list the
 * victims, so we can pick realistic demo wallets. Usage:
 *   node --env-file=.env --import tsx scripts/find-demo-wallets.ts
 */
import { cg } from "./cg";
import { toPoolTrade, type RawTrade, groupSwaps, detectBot } from "../src/lib/core/swaps";
import { findSandwichCandidates } from "../src/lib/core/sandwich";
import type { Leg } from "../src/lib/core/types";

async function main() {
  const pools: string[] = [];
  const src = process.argv[2] ?? 'trending_pools';
  for (const page of [1, 2, 3]) {
    const tr = await cg<any>(`/onchain/networks/solana/${src}`, { page });
    pools.push(...tr.data.filter((p: any) => Number(p.attributes.reserve_in_usd) > 20000).map((p: any) => p.attributes.address));
  }
  console.error('pools', pools.length);
  const now = Math.floor(Date.now() / 1000);
  const victims = new Map<string, { count: number; usd: number; examples: string[] }>();
  for (const pool of pools.slice(0, 60)) {
    let trades: RawTrade[] = [];
    try {
      const r = await cg<any>(`/onchain/networks/solana/pools/${pool}/trades/range`, { from: now - 6 * 3600, to: now - 30, per_page: 300, include_anomalous: true });
      trades = r.data;
    } catch (e) {
      console.error("skip pool", pool.slice(0, 6), (e as Error).message.slice(0, 80));
      continue;
    }
    const pts = trades.map(toPoolTrade);
    for (const t of pts) {
      const leg: Leg = {
        id: t.id, txHash: t.txHash, slot: t.slot, timestamp: t.timestamp, ixIndex: 0, pool, dex: "", signer: t.signer,
        fromToken: t.fromToken, toToken: t.toToken, fromAmount: t.fromAmount, toAmount: t.toAmount,
        fromUsd: null, toUsd: null, volumeUsd: t.volumeUsd, anomalous: t.anomalous,
      };
      const c = findSandwichCandidates(leg, pts, t.signer).filter((x) => x.sameSigner && x.unwindRatio >= 0.9);
      if (c.length) {
        const v = victims.get(t.signer) ?? { count: 0, usd: 0, examples: [] };
        v.count++;
        v.usd += t.volumeUsd ?? 0;
        if (v.examples.length < 3) v.examples.push(t.txHash);
        victims.set(t.signer, v);
      }
    }
    process.stderr.write(".");
  }
  console.error(`\nvictim candidates: ${victims.size}`);
  const ranked = [...victims.entries()].sort((a, b) => b[1].count - a[1].count).slice(0, 25);
  for (const [w, v] of ranked) {
    try {
      const wt = await cg<any>(`/onchain/networks/solana/wallets/${w}/trades`, { per_page: 300, include_anomalous: true });
      const swaps = groupSwaps(wt.data, w);
      const bot = detectBot(swaps);
      const span = swaps.length ? ((swaps[0].timestamp - swaps[swaps.length - 1].timestamp) / 3600).toFixed(1) : "0";
      const vol = swaps.reduce((s, x) => s + (x.notionalUsd ?? 0), 0);
      console.log(JSON.stringify({ wallet: w, sandwichedHits: v.count, swaps7d: swaps.length, more: Boolean(wt.meta?.next_cursor), spanH: span, volUsd: Math.round(vol), bot: bot.reasons, example: v.examples[0] }));
    } catch (e) {
      console.error("wallet fail", w.slice(0, 6), (e as Error).message.slice(0, 80));
    }
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
