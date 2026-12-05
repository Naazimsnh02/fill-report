/**
 * Find retail-like wallets (moderate activity, few cyclic routes) among signers
 * of trending Solana pools. Usage:
 *   node --env-file=.env --import tsx scripts/find-retail.ts [poolsToScan=20] [walletsToCheck=150]
 */
import { cg } from "./cg";
import { groupSwaps, type RawTrade } from "../src/lib/core/swaps";

async function main() {
  const nPools = Number(process.argv[2] ?? 20);
  const nWallets = Number(process.argv[3] ?? 150);
  const pools: string[] = [];
  for (const page of [1, 2]) {
    const tr = await cg<any>("/onchain/networks/solana/trending_pools", { page });
    pools.push(...tr.data.filter((p: any) => Number(p.attributes.reserve_in_usd) > 30000).map((p: any) => p.attributes.address));
  }
  const signers = new Map<string, number>();
  for (const pool of pools.slice(0, nPools)) {
    const r = await cg<any>(`/onchain/networks/solana/pools/${pool}/trades`, {});
    for (const t of r.data as RawTrade[]) signers.set(t.attributes.tx_from_address, (signers.get(t.attributes.tx_from_address) ?? 0) + 1);
  }
  // Signers that appear only a few times in a pool's last 300 trades are less likely to be bots.
  const cands = [...signers.entries()].filter(([, n]) => n <= 3).map(([w]) => w).slice(0, nWallets);
  console.error(`pools ${Math.min(nPools, pools.length)}, signers ${signers.size}, checking ${cands.length}`);
  const out: any[] = [];
  await Promise.all(
    Array.from({ length: 6 }, async (_, k) => {
      for (let i = k; i < cands.length; i += 6) {
        const w = cands[i];
        try {
          const r = await cg<any>(`/onchain/networks/solana/wallets/${w}/trades`, { per_page: 300 });
          const swaps = groupSwaps(r.data, w);
          if (swaps.length < 8 || r.meta?.next_cursor) continue;
          const cyclic = swaps.filter((s) => s.shape === "cyclic").length / swaps.length;
          if (cyclic > 0.1) continue;
          const vol = swaps.reduce((s, x) => s + (x.notionalUsd ?? 0), 0);
          const days = (swaps[0].timestamp - swaps[swaps.length - 1].timestamp) / 86400;
          out.push({ wallet: w, swaps: swaps.length, days: +days.toFixed(1), volUsd: Math.round(vol), avgUsd: Math.round(vol / swaps.length) });
        } catch {}
      }
    }),
  );
  out.sort((a, b) => b.volUsd - a.volUsd);
  for (const o of out) console.log(JSON.stringify(o));
}
main().catch((e) => { console.error(e); process.exit(1); });
