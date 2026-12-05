import Link from "next/link";
import { Bot, Camera } from "lucide-react";
import type { SwapsPayload } from "@/lib/server/report";
import { duration, integer, shortAddress, utc } from "@/lib/ui/format";
import { Badge } from "@/components/ui/Badge";
import { CopyButton } from "@/components/ui/CopyButton";
import { ExternalLink, solscanAccount } from "@/components/ui/ExternalLink";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { Spinner } from "@/components/ui/Spinner";

function coverage(p: SwapsPayload): string {
  const n = p.swaps.length;
  const window = `${p.windowDays}-day window`;
  if (!p.truncated) return `${integer(n)} swap${n === 1 ? "" : "s"} · full ${window}`;
  const oldest = p.swaps.reduce((m, s) => Math.min(m, s.timestamp), p.toSec);
  return `Latest ${integer(n)} of ${integer(p.swapsFound)} swaps · covering ${duration(p.toSec - oldest)} of the ${window}`;
}

export function ReportHeader({
  payload,
  analysing,
  progress,
  snapshot,
}: {
  payload: SwapsPayload;
  analysing: boolean;
  progress: { done: number; total: number };
  snapshot?: { generatedAt: number; liveHref?: string } | null;
}) {
  return (
    <header className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="neutral">Last {payload.windowDays} days</Badge>
        {snapshot ? (
          <Badge tone="accent" title={`Generated ${utc(snapshot.generatedAt)}`}>
            <Camera aria-hidden className="size-3" />
            Saved report · {utc(snapshot.generatedAt)}
          </Badge>
        ) : null}
        {snapshot?.liveHref ? (
          <Link href={snapshot.liveHref} className="text-xs text-accent underline-offset-2 hover:underline">
            Run it live →
          </Link>
        ) : !snapshot ? (
          <Badge tone="live">
            <span aria-hidden className="size-1.5 rounded-full bg-emerald-400" />
            Live
          </Badge>
        ) : null}
      </div>
      <div className="flex min-w-0 items-center gap-1">
        <h1 className="num min-w-0 truncate text-lg font-semibold tracking-tight sm:text-2xl" title={payload.wallet}>
          <span className="sr-only">Fill report for wallet </span>
          <span className="sm:hidden">{shortAddress(payload.wallet, 6)}</span>
          <span className="hidden sm:inline">{payload.wallet}</span>
        </h1>
        <CopyButton value={payload.wallet} label="Copy wallet address" />
        <ExternalLink href={solscanAccount(payload.wallet)} className="shrink-0 text-xs">
          Solscan
        </ExternalLink>
      </div>
      <p className="text-[13px] text-muted">{coverage(payload)}</p>

      {analysing && (
        <div className="space-y-2" aria-live="polite">
          <div className="flex items-center gap-2 text-xs text-muted">
            <Spinner className="size-3.5" label="Analysing" />
            Analysing fills · <span className="num">{integer(progress.done)}</span> of <span className="num">{integer(progress.total)}</span>
          </div>
          <ProgressBar value={progress.done} max={progress.total} label="Analysis progress" />
        </div>
      )}

      {payload.botLikely && (
        <div className="flex gap-3 rounded-xl border border-sky-400/20 bg-sky-400/[0.05] px-4 py-3 text-[13px]">
          <Bot aria-hidden className="mt-0.5 size-4 shrink-0 text-sky-300" />
          <div>
            <p className="font-medium text-sky-100">This wallet trades like a bot</p>
            <p className="mt-0.5 text-xs text-muted">
              {payload.botReasons.join(" · ")}
              {payload.botReasons.length > 0 && ". "}Results cover the most recent fills only and costs may reflect an automated strategy.
            </p>
          </div>
        </div>
      )}
    </header>
  );
}
