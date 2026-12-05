/**
 * Calibration of the pre-trade benchmark. For small trades (< $300) in deep
 * SOL/USDC pools whose LP fee is known, the measured cost against our
 * reference should centre on that fee (impact is negligible at that size).
 * Writes src/data/calibration.json for the methodology page.
 *
 *   node --env-file=.env --import tsx scripts/calibrate.ts
 */
import { writeFileSync } from "node:fs";
import { cg } from "./cg";
import { toPoolTrade, type RawTrade } from "../src/lib/core/swaps";
import { computeReference, costLeg } from "../src/lib/core/reference";
import type { Leg } from "../src/lib/core/types";

const POOLS = [
  { address: "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE", name: "Orca Whirlpool SOL/USDC", feeBps: 4, feeSource: "on-chain Whirlpool account fee_rate = 400 (hundredths of a bp), read 6 Dec 2026" },
  { address: "58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2", name: "Raydium AMM v4 SOL/USDC", feeBps: 25, feeSource: "Raydium AMM v4 trade fee 0.25% (Raydium docs)" },
];

async function main() {
  const now = Math.floor(Date.now() / 1000);
  const out = [];
  for (const p of POOLS) {
    const costs: number[] = [];
    for (let w = 0; w < 24; w++) {
      const to = now - 600 - w * 900; // one 3-minute window every 15 minutes over ~6 hours
      const r = await cg<{ data: RawTrade[] }>(`/onchain/networks/solana/pools/${p.address}/trades/range`, { from: to - 180, to, per_page: 300 });
      const trades = r.data.map(toPoolTrade);
      for (const t of trades) {
        if (!t.volumeUsd || t.volumeUsd > 300 || t.anomalous) continue;
        const leg: Leg = { id: t.id, txHash: t.txHash, slot: t.slot, timestamp: t.timestamp, ixIndex: 0, pool: p.address, dex: "", signer: t.signer, fromToken: t.fromToken, toToken: t.toToken, fromAmount: t.fromAmount, toAmount: t.toAmount, fromUsd: null, toUsd: null, volumeUsd: t.volumeUsd, anomalous: false };
        const ref = computeReference({ leg, poolTrades: trades, cutoffSlot: t.slot, excludeTx: new Set([t.txHash]) });
        if (ref.method !== "two-sided-mid" || (ref.ageSlots ?? 99) > 5) continue;
        const c = costLeg(leg, ref);
        if (c.costBps !== null) costs.push(c.costBps);
      }
      process.stderr.write(".");
    }
    costs.sort((a, b) => a - b);
    const q = (x: number) => costs[Math.floor((costs.length - 1) * x)];
    const bins: Record<string, number> = {};
    for (const c of costs) {
      const b = Math.max(-30, Math.min(70, Math.floor(c / 2) * 2));
      bins[b] = (bins[b] ?? 0) + 1;
    }
    out.push({ ...p, n: costs.length, median: q(0.5), p25: q(0.25), p75: q(0.75), mean: costs.reduce((s, x) => s + x, 0) / costs.length, bins });
    console.error(`\n${p.name}: n=${costs.length} median=${q(0.5)} IQR=[${q(0.25)}, ${q(0.75)}] fee=${p.feeBps}`);
  }
  writeFileSync("src/data/calibration.json", JSON.stringify({ generatedAt: now, binWidthBps: 2, maxTradeUsd: 300, pools: out }, null, 2));
}
main().catch((e) => { console.error(e); process.exit(1); });
