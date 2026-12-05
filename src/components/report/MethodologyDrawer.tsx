"use client";

import { CoinGeckoAttribution } from "@/components/brand/CoinGeckoAttribution";
import { Drawer } from "@/components/ui/Drawer";

const ITEMS: { title: string; body: string }[] = [
  {
    title: "Pre-trade reference",
    body: "For each hop we take other traders’ fills in the same pool from slots strictly before yours (so neither your fill nor a same-block front-run can leak in). The reference is the median of the most recent trades on both sides; using both sides cancels the LP-fee bounce. The spread of those trades gives the ± band.",
  },
  {
    title: "Price cost",
    body: "Cost = 1 − realised rate ÷ reference rate, per hop, converted to USD at CoinGecko’s trade price. It contains price impact, pool fees taken inside the swap amounts, any sandwich loss, and other traders’ flow in your slot ahead of you. Fees charged on top of the swap show under “Terminal & protocol fees”, so the total is exact even where the split varies by venue. Negative values mean you filled better than the pre-trade price.",
  },
  {
    title: "Confidence and exclusions",
    body: "High: fresh two-sided reference from an active pool (and, where one exists, an independent pool’s 15-second candle within tolerance). Medium: usable but one-sided, older or thinly traded. Low: no fair benchmark — the fill is shown and labelled, but its price cost is left out of every total, with the reason.",
  },
  {
    title: "Sandwiches",
    body: "Confirmed: a front-run and back-run by the same signer in the same block around your fill, with block positions. Probable: linked by program instead of signer. Extraction is the attacker’s profit × your pro-rata share — a lower bound. Unverified leads are shown but never counted.",
  },
  {
    title: "Fees, tips and reconciliation",
    body: "Base and priority fees come from the transaction (counted only when this wallet paid them). Tips are transfers to tip accounts published by the landing services themselves. We then reconcile your SOL balance change against fees, tips, rent and transfers; anything unexplained is shown as a residual.",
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
