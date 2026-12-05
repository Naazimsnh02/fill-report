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
        label="SOL flow reconciled"
        value={
          <>
            {integer(s.reconciled)}
            <span className="text-sm font-normal text-faint"> / {integer(s.feesAvailable)}</span>
          </>
        }
        sub={`${s.reconciledExact} exact · ${s.reconciledAttributed} fees attributed${s.withResidual ? ` · ${s.withResidual} unexplained` : ""}`}
        hint="Exact: the wallet's SOL change matched swap + fees + tips + rent to within 10,000 lamports. Attributed: the rest was fee-sized SOL sent outside the swap, counted as terminal & protocol fees. Unexplained residuals are shown and not counted."
      />
      <Stat label="Fees" value={usd(feesUsd)} sub="base + priority + terminal" hint="Base and priority fees only when this wallet paid the fee." />
      <Stat label="Tips" value={usd(s.breakdown.tipsUsd)} sub={s.tippedAndSandwiched ? `${s.tippedAndSandwiched} tipped and still sandwiched` : "Jito and landing services"} />
      <Stat
        label="Price evidence"
        value={
          <>
            {integer(s.swapsIncluded)}
            <span className="text-sm font-normal text-faint"> / {integer(s.swapsAnalysed)}</span>
          </>
        }
        sub={`${s.includedConfidence.high} high · ${s.includedConfidence.medium} medium · ${s.swapsExcluded} excluded${s.failedCount ? ` · ${s.failedCount} failed tx` : ""}`}
        hint="Swaps whose price cost is counted, by confidence. Excluded swaps are listed with the reason and left out of the price total."
      />
    </section>
  );
}
