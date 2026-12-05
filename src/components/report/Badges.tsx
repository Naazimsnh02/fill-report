import { Sandwich as SandwichIcon } from "lucide-react";
import type { Sandwich, SwapAnalysis } from "@/lib/core/types";
import { Badge } from "@/components/ui/Badge";
import { Tooltip } from "@/components/ui/Tooltip";
import { exclusionText } from "./metrics";

export function ConfidenceBadge({ row, withTooltip = true }: { row: SwapAnalysis; withTooltip?: boolean }) {
  const badge = !row.included ? (
    <Badge tone="excluded">Excluded</Badge>
  ) : row.confidence === "high" ? (
    <Badge tone="high">High</Badge>
  ) : (
    <Badge tone="medium">Medium</Badge>
  );
  if (!withTooltip) return badge;
  const reasons = row.included ? row.legs.flatMap((l) => l.reasons) : [];
  const content = row.included ? (
    <span>
      <span className="font-medium">{row.confidence === "high" ? "High confidence" : "Medium confidence"}</span>
      {reasons.length > 0 && (
        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted">
          {[...new Set(reasons)].map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}
    </span>
  ) : (
    <span>
      <span className="font-medium">Excluded from totals.</span> <span className="text-muted">{exclusionText(row)}</span>
    </span>
  );
  return <Tooltip content={content}>{badge}</Tooltip>;
}

const TIER_COPY: Record<Sandwich["tier"], { label: string; tip: string }> = {
  confirmed: { label: "Sandwiched", tip: "Confirmed: front-run and back-run by the same signer around your fill, unwound in the same block." },
  probable: { label: "Probable", tip: "Probable sandwich: matching front/back trades linked by program, counted in totals as a lower bound." },
  unverified: { label: "Lead", tip: "Unverified lead: a suspicious pattern without enough block-order evidence. Not counted in totals." },
};

export function SandwichBadge({ tier, focusable = true }: { tier: Sandwich["tier"]; focusable?: boolean }) {
  const c = TIER_COPY[tier];
  return (
    <Tooltip content={c.tip} focusable={focusable}>
      <Badge tone={tier === "unverified" ? "neutral" : "sandwich"} className={tier === "probable" ? "opacity-85" : undefined}>
        <SandwichIcon aria-hidden className="size-3" />
        {c.label}
      </Badge>
    </Tooltip>
  );
}
