"use client";

import { CoinGeckoAttribution } from "@/components/brand/CoinGeckoAttribution";
import { Drawer } from "@/components/ui/Drawer";

const ITEMS: { title: string; body: string }[] = [
  {
    title: "Pre-trade reference",
    body: "For each hop we take other traders’ fills in the same pool from slots strictly before yours (so neither your fill nor a same-block front-run can leak in). The reference is the mid of the most recent buys and sells; using both sides cancels the pool-fee bounce. The ± band comes from their spread, widened when the newest trade is stale.",
  },
  {
    title: "Price cost",
    body: "Cost = 1 − realised rate ÷ reference rate, per hop, converted to USD at CoinGecko’s trade price. It contains price impact, pool fees taken inside the swap amounts, any sandwich loss, and other traders’ flow in your slot ahead of you. Fees charged on top of the swap show under “Terminal & protocol fees”, so the total is exact even where the split varies by venue. Negative values mean you filled better than the pre-trade price.",
  },
  {
    title: "Confidence and exclusions",
    body: "High: fresh two-sided reference from an active pool (and, where one exists, an independent pool’s 15-second candle within tolerance). Medium: usable but one-sided, older or thinly traded. Excluded: no fair benchmark (none in the prior 60 s, band over ±5%, too thin, flagged by CoinGecko, or a cyclic route). The fill is shown and labelled, but its price cost is left out of every total, with the reason.",
  },
  {
    title: "Sandwiches",
    body: "A front-run and back-run around your fill, linked by the same signer (or the same bot program under strict conditions), with order proven by position in the block. Confirmed: all three in one slot, within 5 positions. Probable: strictly ordered across nearby slots. Extraction is the attacker’s profit × your pro-rata share, a lower bound. Unverified leads are shown but never counted.",
  },
  {
    title: "Fees, tips and reconciliation",
    body: "Base and priority fees come from the transaction (counted only when this wallet paid them). Tips are transfers to tip accounts published by the landing services themselves. We then reconcile your SOL balance change against the swap, fees, tips and rent. Fee-sized SOL sent elsewhere is counted as terminal & protocol fees (capped at 3% of the swap); anything else unexplained is shown as a residual and not counted.",
  },
  {
    title: "Coverage",
    body: "We analyse the most recent fills in the window, up to a fixed maximum per report. When there are more, the header says exactly how much of the window is covered.",
  },
];

export function MethodologyDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Drawer open={open} onClose={onClose} title="Methodology" description="How every number in this report is produced.">
      <div className="space-y-6">
        {ITEMS.map((i) => (
          <section key={i.title}>
            <h3 className="text-[14px] font-medium tracking-tight text-fg">{i.title}</h3>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{i.body}</p>
          </section>
        ))}
        <div className="border-t border-line pt-4">
          <CoinGeckoAttribution />
        </div>
      </div>
    </Drawer>
  );
}
