import { COST_CATEGORIES } from "@/components/report/palette";

const DESCRIPTIONS: Record<(typeof COST_CATEGORIES)[number]["key"], string> = {
  impact: "Realised rate vs the pool’s pre-trade price, including fees taken inside the swap",
  sandwich: "Evidenced extraction by a front-run and back-run around you",
  priority: "Compute-unit price you paid to be scheduled",
  tips: "Jito and other landing-service tips",
  base: "The fixed signature fee",
  terminal: "Fees charged on top of the swap: trading terminals, protocol and creator fees",
};

export function WhatWeMeasure() {
  return (
    <section aria-labelledby="measure-heading" className="border-y border-line bg-panel/50">
      <div className="mx-auto w-full max-w-5xl px-5 py-10">
        <h2 id="measure-heading" className="text-sm font-semibold tracking-tight">
          What we measure
        </h2>
        <ul className="mt-5 grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          {COST_CATEGORIES.map((c) => (
            <li key={c.key} className="flex gap-3">
              <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full" style={{ background: c.color }} />
              <span>
                <span className="block text-[13px] font-medium">{c.label}</span>
                <span className="block text-[13px] leading-relaxed text-muted">{DESCRIPTIONS[c.key]}</span>
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-xs leading-relaxed text-faint">
          Fills without enough evidence for a reliable benchmark are shown, labelled and left out of totals — never guessed.
        </p>
      </div>
    </section>
  );
}
