import type { VenueRow } from "@/lib/core/report";
import { bps, integer, usd } from "@/lib/ui/format";
import { Card, CardHeader } from "@/components/ui/Card";
import { cn } from "@/components/ui/cn";

function VenueTable({ caption, rows, keyLabel }: { caption: string; rows: VenueRow[]; keyLabel: string }) {
  const max = Math.max(...rows.map((r) => Math.abs(r.costUsd)), 0);
  return (
    <div className="min-w-0">
      <table className="w-full table-fixed text-[13px]">
        <caption className="pb-2 text-left text-xs font-medium text-faint">{caption}</caption>
        <thead>
          <tr className="text-[11px] text-faint">
            <th scope="col" className="w-[38%] pb-2 text-left font-normal">
              {keyLabel}
            </th>
            <th scope="col" className="pb-2 text-right font-normal">
              Swaps
            </th>
            <th scope="col" className="hidden pb-2 text-right font-normal sm:table-cell">
              Volume
            </th>
            <th scope="col" className="w-[30%] pb-2 text-right font-normal">
              Cost
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={4} className="py-4 text-center text-xs text-faint">
                No included fills yet
              </td>
            </tr>
          )}
          {rows.map((r) => {
            const w = max > 0 ? (Math.abs(r.costUsd) / max) * 100 : 0;
            return (
              <tr key={r.key} className="border-t border-line">
                <th scope="row" className="truncate py-2 pr-2 text-left font-normal text-fg" title={r.key}>
                  {r.key}
                </th>
                <td className="num py-2 text-right text-muted">{integer(r.swaps)}</td>
                <td className="num hidden py-2 text-right text-muted sm:table-cell">{usd(r.volumeUsd, { compact: true })}</td>
                <td className="relative py-2 pl-2 text-right">
                  <span
                    aria-hidden
                    className={cn("absolute bottom-0.5 right-0 h-[3px] rounded-full", r.costUsd < 0 ? "bg-improve/70" : "bg-impact/70")}
                    style={{ width: `${w}%` }}
                  />
                  <span className="num relative block text-fg">{usd(r.costUsd)}</span>
                  <span className="num relative block text-[11px] text-faint">{bps(r.costBps)}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function VenueBreakdown({ byVenue, byRouter }: { byVenue: VenueRow[]; byRouter: VenueRow[] }) {
  return (
    <Card aria-labelledby="venues-heading">
      <CardHeader id="venues-heading" title="Where it cost you" description="Price impact + sandwich on included fills, by venue and by router." />
      <div className="grid gap-8 px-5 pb-5 pt-4 sm:px-6 lg:grid-cols-2">
        <VenueTable caption="By venue" keyLabel="Venue" rows={byVenue} />
        <VenueTable caption="By router" keyLabel="Router" rows={byRouter} />
      </div>
    </Card>
  );
}
