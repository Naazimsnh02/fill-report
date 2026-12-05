"use client";

import { ChevronDown, ChevronsUpDown, ChevronUp, ListFilter } from "lucide-react";
import { memo, useMemo, useState, type ReactNode } from "react";
import type { Swap, SwapAnalysis } from "@/lib/core/types";
import { bpsNumber, usd } from "@/lib/ui/format";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tooltip } from "@/components/ui/Tooltip";
import { cn } from "@/components/ui/cn";
import { ConfidenceBadge, SandwichBadge } from "./Badges";
import { rowBandBps, rowCostUsd, rowFeesUsd, topSandwichTier, venueLabel } from "./metrics";
import { TokenPair, type TokenMap } from "./Token";

export type FillFilter = "all" | "included" | "excluded" | "sandwiched";
type SortKey = "time" | "size" | "costUsd" | "costBps";
type SortDir = "asc" | "desc";

interface Item {
  swap: Swap;
  row: SwapAnalysis | undefined;
}

const matches = (f: FillFilter, it: Item) =>
  f === "all" ||
  (f === "included" && it.row?.included === true) ||
  (f === "excluded" && it.row !== undefined && !it.row.included) ||
  (f === "sandwiched" && (it.row?.sandwiches.length ?? 0) > 0);

const sortValue = (k: SortKey, it: Item): number | null =>
  k === "time"
    ? it.swap.timestamp
    : k === "size"
      ? it.swap.notionalUsd
      : k === "costUsd"
        ? (it.row ? rowCostUsd(it.row) : null)
        : (it.row?.priceCostBps ?? null);

function CostBps({ row }: { row: SwapAnalysis }) {
  if (row.priceCostBps === null) return <span className="text-faint">—</span>;
  const band = rowBandBps(row);
  return (
    <span className={cn("num", row.priceCostBps < 0 && "text-emerald-300")}>
      {bpsNumber(row.priceCostBps)}
      {band !== null && band > 0 && <span className="ml-1 text-[11px] text-faint">±{bpsNumber(band)}</span>}
    </span>
  );
}

function CostUsd({ row, focusable = true }: { row: SwapAnalysis; focusable?: boolean }) {
  const v = rowCostUsd(row);
  if (v === null) return <span className="text-faint">—</span>;
  const el = <span className={cn("num", v < 0 && "text-emerald-300", !row.included && "line-through decoration-faint/60")}>{usd(v)}</span>;
  return row.included ? el : (
    <Tooltip content="Measured but not counted in totals: the benchmark evidence is too weak." focusable={focusable}>
      {el}
    </Tooltip>
  );
}

function SandwichCell({ row }: { row: SwapAnalysis }) {
  const tier = topSandwichTier(row);
  return tier ? <SandwichBadge tier={tier} /> : <span className="text-faint">—</span>;
}

const FillRow = memo(function FillRow({
  item,
  tokens,
  pending,
  onSelect,
}: {
  item: Item;
  tokens: TokenMap;
  pending: boolean;
  onSelect: (tx: string) => void;
}) {
  const { swap, row } = item;
  const dim = row !== undefined && !row.included;
  const placeholder = pending ? <Skeleton className="ml-auto h-3.5 w-12" /> : <span className="text-faint">—</span>;
  const fees = row ? rowFeesUsd(row) : null;

  return (
    <tr
      onClick={() => row && onSelect(swap.txHash)}
      className={cn("group border-t border-line transition-colors", row && "cursor-pointer hover:bg-white/[0.025]", dim && "text-muted")}
    >
      <td className="whitespace-nowrap py-2.5 pl-5 pr-3 text-xs text-muted sm:pl-6">
        <RelativeTime sec={swap.timestamp} />
      </td>
      <td className={cn("max-w-[220px] py-2.5 pr-3", dim && "opacity-70")}>
        <button
          type="button"
          disabled={!row}
          onClick={(e) => {
            e.stopPropagation();
            onSelect(swap.txHash);
          }}
          aria-label={`View evidence for swap ${swap.txHash.slice(0, 8)}`}
          className="flex max-w-full items-center rounded-sm text-left text-[13px] text-fg enabled:hover:text-accent disabled:cursor-default"
        >
          <TokenPair tokens={tokens} from={swap.inputToken} to={swap.outputToken} />
        </button>
      </td>
      <td className={cn("num whitespace-nowrap py-2.5 pr-3 text-right text-[13px]", dim && "opacity-70")}>{usd(swap.notionalUsd, { compact: true })}</td>
      <td className={cn("max-w-[160px] truncate py-2.5 pr-3 text-xs text-muted", dim && "opacity-70")} title={swap.legs.map((l) => l.dex).join(" → ")}>
        {venueLabel(swap)}
        {swap.legs.length > 1 && <span className="text-faint"> · {swap.legs.length} hops</span>}
      </td>
      <td className={cn("whitespace-nowrap py-2.5 pr-3 text-right text-[13px]", dim && "opacity-70")}>{row ? <CostBps row={row} /> : placeholder}</td>
      <td className="whitespace-nowrap py-2.5 pr-3 text-right text-[13px]">{row ? <CostUsd row={row} /> : placeholder}</td>
      <td className="py-2.5 pr-3">{row ? <SandwichCell row={row} /> : pending ? <Skeleton className="h-4 w-16 rounded-full" /> : null}</td>
      <td className={cn("num whitespace-nowrap py-2.5 pr-3 text-right text-[13px]", dim && "opacity-70")}>
        {row ? fees === null ? <span className="text-faint">—</span> : usd(fees) : placeholder}
      </td>
      <td className="py-2.5 pr-5 sm:pr-6">
        {row ? <ConfidenceBadge row={row} /> : pending ? <Skeleton className="h-4 w-14 rounded-full" /> : <Badge tone="excluded">Not analysed</Badge>}
      </td>
    </tr>
  );
});

function FillCard({ item, tokens, pending, onSelect }: { item: Item; tokens: TokenMap; pending: boolean; onSelect: (tx: string) => void }) {
  const { swap, row } = item;
  const tier = row ? topSandwichTier(row) : null;
  return (
    <li className={cn("border-t border-line", row && !row.included && "text-muted")}>
      <button
        type="button"
        disabled={!row}
        onClick={() => onSelect(swap.txHash)}
        className="flex w-full flex-col gap-2 px-5 py-3.5 text-left transition-colors enabled:hover:bg-white/[0.025]"
      >
        <span className="flex w-full items-center justify-between gap-3">
          <TokenPair tokens={tokens} from={swap.inputToken} to={swap.outputToken} className="text-[13px] text-fg" />
          <span className="num shrink-0 text-[13px]">
            {row ? <CostUsd row={row} focusable={false} /> : pending ? <Skeleton className="h-3.5 w-14" /> : "—"}
          </span>
        </span>
        <span className="flex w-full items-center justify-between gap-3 text-[11px] text-faint">
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            <RelativeTime sec={swap.timestamp} focusable={false} />
            <span>·</span>
            <span className="num">{usd(swap.notionalUsd, { compact: true })}</span>
            <span>·</span>
            <span className="truncate">{venueLabel(swap)}</span>
          </span>
          <span className="shrink-0">{row ? <CostBps row={row} /> : null}</span>
        </span>
        {row && (
          <span className="flex flex-wrap items-center gap-1.5">
            <ConfidenceBadge row={row} withTooltip={false} />
            {tier && <SandwichBadge tier={tier} focusable={false} />}
            {!row.included && <span className="truncate text-[11px] text-faint">{row.exclusionReasons[0]}</span>}
          </span>
        )}
      </button>
    </li>
  );
}

function SortHeader({
  label,
  k,
  sort,
  onSort,
  align = "right",
  className,
}: {
  label: ReactNode;
  k: SortKey;
  sort: { key: SortKey; dir: SortDir };
  onSort: (k: SortKey) => void;
  align?: "left" | "right";
  className?: string;
}) {
  const active = sort.key === k;
  const Icon = !active ? ChevronsUpDown : sort.dir === "asc" ? ChevronUp : ChevronDown;
  return (
    <th scope="col" aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"} className={cn("pb-2.5 pr-3 font-normal", align === "right" ? "text-right" : "text-left", className)}>
      <button
        type="button"
        onClick={() => onSort(k)}
        className={cn("inline-flex items-center gap-1 rounded-sm transition-colors hover:text-fg", active && "text-fg")}
      >
        {label}
        <Icon aria-hidden className="size-3" />
      </button>
    </th>
  );
}

export function FillsTable({
  swaps,
  rowsByTx,
  tokens,
  pending,
  filter,
  onFilterChange,
  onSelect,
}: {
  swaps: Swap[];
  rowsByTx: Map<string, SwapAnalysis>;
  tokens: TokenMap;
  /** Analysis still running: rows without results show skeleton cells. */
  pending: boolean;
  filter: FillFilter;
  onFilterChange: (f: FillFilter) => void;
  onSelect: (tx: string) => void;
}) {
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: "time", dir: "desc" });

  const items = useMemo<Item[]>(() => swaps.map((swap) => ({ swap, row: rowsByTx.get(swap.txHash) })), [swaps, rowsByTx]);

  const counts = useMemo(() => {
    const c: Record<FillFilter, number> = { all: items.length, included: 0, excluded: 0, sandwiched: 0 };
    for (const it of items) for (const f of ["included", "excluded", "sandwiched"] as const) if (matches(f, it)) c[f]++;
    return c;
  }, [items]);

  const visible = useMemo(() => {
    const dir = sort.dir === "asc" ? 1 : -1;
    return items
      .filter((it) => matches(filter, it))
      .sort((a, b) => {
        const x = sortValue(sort.key, a);
        const y = sortValue(sort.key, b);
        if (x === null && y === null) return b.swap.timestamp - a.swap.timestamp;
        if (x === null) return 1;
        if (y === null) return -1;
        return (x - y) * dir;
      });
  }, [items, filter, sort]);

  const onSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "desc" }));

  const options = [
    { value: "all" as const, label: "All", count: counts.all },
    { value: "included" as const, label: "Included", count: counts.included },
    { value: "excluded" as const, label: "Excluded", count: counts.excluded },
    { value: "sandwiched" as const, label: "Sandwiched", count: counts.sandwiched },
  ];

  return (
    <Card id="fills" aria-labelledby="fills-heading" className="scroll-mt-6">
      <CardHeader
        id="fills-heading"
        title="Every fill"
        description="Click a fill to see the evidence. Excluded fills are dimmed and left out of totals."
        action={
          <div className="-mx-1 max-w-full overflow-x-auto px-1">
            <SegmentedControl label="Filter fills" options={options} value={filter} onChange={onFilterChange} size="sm" />
          </div>
        }
      />

      {visible.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-6 py-12 text-center text-[13px] text-faint">
          <ListFilter aria-hidden className="size-5" />
          No fills match this filter.
        </div>
      ) : (
        <>
          <div className="mt-4 hidden overflow-x-auto md:block">
            <table className="w-full min-w-[920px] text-left">
              <thead className="text-[11px] text-faint">
                <tr>
                  <SortHeader label="Time" k="time" sort={sort} onSort={onSort} align="left" className="pl-5 sm:pl-6" />
                  <th scope="col" className="pb-2.5 pr-3 font-normal">
                    Pair
                  </th>
                  <SortHeader label="Size" k="size" sort={sort} onSort={onSort} />
                  <th scope="col" className="pb-2.5 pr-3 font-normal">
                    Venue
                  </th>
                  <SortHeader label="Cost bps" k="costBps" sort={sort} onSort={onSort} />
                  <SortHeader label="Cost" k="costUsd" sort={sort} onSort={onSort} />
                  <th scope="col" className="pb-2.5 pr-3 font-normal">
                    Sandwich
                  </th>
                  <th scope="col" className="pb-2.5 pr-3 text-right font-normal">
                    Fees + tips
                  </th>
                  <th scope="col" className="pb-2.5 pr-5 font-normal sm:pr-6">
                    Confidence
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((it) => (
                  <FillRow key={it.swap.txHash} item={it} tokens={tokens} pending={pending} onSelect={onSelect} />
                ))}
              </tbody>
            </table>
          </div>
          <ul className="mt-4 md:hidden">
            {visible.map((it) => (
              <FillCard key={it.swap.txHash} item={it} tokens={tokens} pending={pending} onSelect={onSelect} />
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
