import { Gauge, Sandwich, TrendingDown, Zap, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { Recommendation } from "@/lib/core/report";
import { usd } from "@/lib/ui/format";
import { Card, CardHeader } from "@/components/ui/Card";
import { TxLink } from "./evidence/parts";

const ICON: Record<Recommendation["id"], { icon: LucideIcon; tint: string }> = {
  "slippage-cap": { icon: Gauge, tint: "text-amber-300 bg-amber-400/10" },
  impact: { icon: TrendingDown, tint: "text-sky-300 bg-sky-400/10" },
  sandwich: { icon: Sandwich, tint: "text-rose-300 bg-rose-400/10" },
  tips: { icon: Zap, tint: "text-violet-300 bg-violet-400/10" },
};

const SHOWN = 4;

function Evidence({ txs }: { txs: string[] }) {
  if (!txs.length) return null;
  const rest = txs.slice(SHOWN);
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-faint">
      <span>Evidence:</span>
      {txs.slice(0, SHOWN).map((t) => (
        <TxLink key={t} sig={t} />
      ))}
      {rest.length > 0 && (
        <details className="group">
          <summary className="cursor-pointer list-none rounded-sm text-muted hover:text-fg">+{rest.length} more</summary>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
            {rest.map((t) => (
              <TxLink key={t} sig={t} />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

export function Recommendations({ recs, fixItSlot }: { recs: Recommendation[]; fixItSlot?: ReactNode }) {
  return (
    <Card aria-labelledby="recs-heading">
      <CardHeader id="recs-heading" title="What to change" description="Each suggestion is derived from the fills above and links to them." />
      {recs.length === 0 ? (
        <p className="px-6 py-8 text-center text-[13px] text-faint">Not enough clean fills yet to make a recommendation.</p>
      ) : (
        <ul className="mt-4 divide-y divide-line border-t border-line">
          {recs.map((r) => {
            const { icon: Icon, tint } = ICON[r.id];
            return (
              <li key={`${r.id}:${r.scope ?? ""}`} className="flex gap-3.5 px-5 py-4 sm:px-6">
                <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${tint}`}>
                  <Icon aria-hidden className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="text-[14px] font-medium tracking-tight text-fg">{r.title}</h3>
                  <p className="mt-1 text-[13px] leading-relaxed text-muted">{r.detail}</p>
                  {r.wouldHaveReverted && r.wouldHaveReverted.count > 0 && (
                    <p className="mt-2 text-xs text-muted">
                      Would have reverted <span className="num text-fg">{r.wouldHaveReverted.count}</span> sandwiched fill
                      {r.wouldHaveReverted.count > 1 ? "s" : ""}, avoiding ≥ <span className="num text-fg">{usd(r.wouldHaveReverted.savedUsd)}</span>:{" "}
                      {r.wouldHaveReverted.txs.slice(0, SHOWN).map((t) => (
                        <span key={t} className="mr-2">
                          <TxLink sig={t} />
                        </span>
                      ))}
                    </p>
                  )}
                  <Evidence txs={r.evidenceTxs} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {fixItSlot && <div className="border-t border-line px-5 py-4 sm:px-6">{fixItSlot}</div>}
    </Card>
  );
}
