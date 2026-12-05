import type { ReactNode } from "react";
import type { ReportSummary } from "@/lib/core/report";
import { bpsNumber, integer, usd } from "@/lib/ui/format";
import { Tooltip } from "@/components/ui/Tooltip";

function Stat({ label, value, sub, hint }: { label: string; value: ReactNode; sub?: ReactNode; hint?: string }) {
  const labelEl = <span className="text-xs text-muted">{label}</span>;
  return (
    <div className="flex min-w-0 flex-col justify-between gap-3 bg-panel p-4 sm:p-5">
      {hint ? <Tooltip content={hint}>{labelEl}</Tooltip> : labelEl}
      <div>
        <div className="num truncate text-xl font-semibold tracking-tight text-fg">{value}</div>
        {sub && <div className="mt-1 text-[11px] leading-snug text-faint">{sub}</div>}
      </div>
    </div>
  );
}

const bpsOrDash = (n: number | null) => (n === null ? "—" : `${bpsNumber(n)}`);

export function StatGrid({ summary }: { summary: ReportSummary }) {
  const s = summary;
  const feesUsd = s.breakdown.baseFeeUsd + s.breakdown.priorityUsd + s.breakdown.terminalFeeUsd;
  return (
    <section aria-label="Key statistics" className="grid grid-cols-2 gap-px overflow-hidden rounded-[14px] border border-line bg-line md:grid-cols-3 xl:grid-cols-6">
      <Stat
        label="Median cost"
        value={
          <>
            {bpsOrDash(s.medianCostBps)} <span className="text-xs font-normal text-faint">bps</span>
          </>
        }
        sub={`p90 ${bpsOrDash(s.p90CostBps)} bps`}
        hint="Per-fill price cost vs the pre-trade reference, over included fills."
      />
      <Stat
        label="Sandwiches"
        value={
          <span className={s.sandwiches.confirmed + s.sandwiches.probable > 0 ? "text-rose-300" : undefined}>
            {integer(s.sandwiches.confirmed + s.sandwiches.probable)}
          </span>
        }
        sub={`${s.sandwiches.confirmed} confirmed · ${s.sandwiches.probable} probable${s.sandwiches.unverified ? ` · ${s.sandwiches.unverified} leads` : ""}`}
        hint="Confirmed and probable sandwiches count in totals. Unverified leads are shown but not counted."
      />
      <Stat
        label="Every lamport accounted for"
        value={
          <>
            {integer(s.reconciled)}
            <span className="text-sm font-normal text-faint"> / {integer(s.feesAvailable)}</span>
          </>
        }
        sub={s.withResidual ? `${s.withResidual} with an unexplained residual` : "transactions reconciled"}
        hint="Your observed SOL balance change matched fees + tips + rent + transfers to the lamport."
      />
      <Stat label="Fees" value={usd(feesUsd)} sub="base + priority + terminal" hint="Base and priority fees only when this wallet paid the fee." />
      <Stat label="Tips" value={usd(s.breakdown.tipsUsd)} sub={s.tippedAndSandwiched ? `${s.tippedAndSandwiched} tipped and still sandwiched` : "Jito and landing services"} />
      <Stat
        label="Failed transactions"
        value={integer(s.failedCount)}
        sub={`${s.confidence.high} high · ${s.confidence.medium} medium · ${s.confidence.low} low confidence`}
        hint="Failed transactions still pay fees."
      />
    </section>
  );
}
