import { CircleQuestionMark } from "lucide-react";
import type { ReportSummary } from "@/lib/core/report";
import { bps, integer, pct, usd } from "@/lib/ui/format";
import { Card } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tooltip } from "@/components/ui/Tooltip";
import { cn } from "@/components/ui/cn";
import { COST_CATEGORIES, IMPROVEMENT_COLOR } from "./palette";

interface Segment {
  key: string;
  label: string;
  color: string;
  usd: number;
  note?: string;
}

function segments(s: ReportSummary): { positive: Segment[]; improvement: number } {
  const b = s.breakdown;
  const positive: Segment[] = [];
  let improvement = 0;
  for (const c of COST_CATEGORIES) {
    const v = b[c.breakdownKey];
    if (c.key === "impact" && v < 0) {
      improvement = v;
      continue;
    }
    positive.push({
      key: c.key,
      label: c.label,
      color: c.color,
      usd: v,
      note: c.key === "sandwich" && b.sandwichProbableUsd > 0 ? `of which probable ${usd(b.sandwichProbableUsd)}` : undefined,
    });
  }
  return { positive, improvement };
}

export function HeroTotal({
  summary,
  totalSwaps,
  pending,
  onShowExcluded,
}: {
  summary: ReportSummary;
  /** Swaps in the report (analysed or still pending). */
  totalSwaps: number;
  pending: boolean;
  onShowExcluded: () => void;
}) {
  const { positive, improvement } = segments(summary);
  const positiveTotal = positive.reduce((a, x) => a + Math.max(0, x.usd), 0);
  const net = summary.totalUsd;
  const isImprovement = net < 0;

  return (
    <Card aria-labelledby="hero-total-label" className="relative overflow-hidden p-5 sm:p-7">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p id="hero-total-label" className="flex items-center gap-1.5 text-[13px] text-muted">
            {isImprovement ? "Net price improvement" : "Hidden cost of your fills"}
            <Tooltip
              content="Sum of price cost vs the pre-trade reference (included fills only), evidenced sandwich extraction, priority fees, tips, base fees and terminal fees. 1 bps = 0.01%."
            >
              <CircleQuestionMark aria-label="What is included" className="size-3.5 text-faint" />
            </Tooltip>
          </p>
          <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className={cn("num text-4xl font-semibold tracking-tight sm:text-5xl", isImprovement && "text-emerald-300")}>
              {usd(Math.abs(net))}
            </span>
            {summary.bandUsd > 0 && (
              <Tooltip content="Uncertainty of the reference prices (≈95%). Fills with a two-sided reference combine as independent errors; one-sided fills add up linearly because a fee bias would point the same way on each.">
                <span className="num text-sm text-muted">± {usd(summary.bandUsd)}</span>
              </Tooltip>
            )}
            {pending && <span className="text-xs text-faint">so far</span>}
          </div>
          <p className="mt-2 text-[13px] text-muted">
            <span className="num text-fg">{bps(summary.costBpsOfVolume)}</span> of included volume
            <span className="text-faint"> (price impact + sandwich)</span>
          </p>
        </div>
        <div className="text-[13px] text-muted lg:text-right">
          <p>
            <span className="num text-fg">{integer(summary.swapsIncluded)}</span> of{" "}
            <span className="num text-fg">{integer(totalSwaps)}</span> swaps included ·{" "}
            <span className="num text-fg">{usd(summary.volumeUsd, { compact: true })}</span> volume
          </p>
          {summary.volumeUsd + summary.excludedVolumeUsd > 0 && (
            <p className="mt-1 text-faint">
              Price cost measured on{" "}
              <span className="num">{Math.round((100 * summary.volumeUsd) / (summary.volumeUsd + summary.excludedVolumeUsd))}%</span> of your volume
            </p>
          )}
          {summary.swapsExcluded > 0 && (
            <p className="mt-1">
              <span className="num">{integer(summary.swapsExcluded)}</span> excluded ·{" "}
              <span className="num">{usd(summary.excludedVolumeUsd, { compact: true })}</span> volume{" "}
              <button
                type="button"
                onClick={onShowExcluded}
                className="rounded-sm text-accent underline-offset-2 hover:underline"
              >
                why?
              </button>
            </p>
          )}
        </div>
      </div>

      <div className="mt-7">
        {positiveTotal > 0 ? (
          <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full" role="img" aria-label="Cost breakdown">
            {positive
              .filter((x) => x.usd > 0)
              .map((x) => (
                <span
                  key={x.key}
                  title={`${x.label}: ${usd(x.usd)}`}
                  className="h-full min-w-[3px] transition-[flex-grow] duration-500"
                  style={{ flexGrow: x.usd, flexBasis: 0, background: x.color }}
                />
              ))}
          </div>
        ) : pending ? (
          <Skeleton className="h-2.5 w-full rounded-full" />
        ) : (
          <div className="h-2.5 w-full rounded-full bg-white/[0.05]" />
        )}

        <ul className="mt-5 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
          {positive.map((x) => (
            <li key={x.key} className="flex items-start gap-2.5">
              <span aria-hidden className="mt-1 size-2.5 shrink-0 rounded-[3px]" style={{ background: x.color }} />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-3 text-[13px]">
                  <span className="truncate text-muted">{x.label}</span>
                  <span className="num shrink-0 text-fg">{usd(x.usd)}</span>
                </span>
                <span className="flex justify-between gap-3 text-[11px] text-faint">
                  <span>{x.note ?? (x.key === "sandwich" ? "lower bound" : "")}</span>
                  <span className="num">{positiveTotal > 0 ? pct(Math.max(0, x.usd) / positiveTotal) : "—"}</span>
                </span>
              </span>
            </li>
          ))}
          {improvement < 0 && (
            <li className="flex items-start gap-2.5">
              <span aria-hidden className="mt-1 size-2.5 shrink-0 rounded-[3px]" style={{ background: IMPROVEMENT_COLOR }} />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-3 text-[13px]">
                  <span className="truncate text-muted">Price improvement</span>
                  <span className="num shrink-0 text-emerald-300">{usd(improvement)}</span>
                </span>
                <span className="block text-[11px] text-faint">Fills beat the pre-trade price net of sandwiches; offsets fees</span>
              </span>
            </li>
          )}
        </ul>
      </div>
    </Card>
  );
}
