import { CalendarSearch, Inbox, TriangleExclamationPoint } from "lucide-react";
import Link from "next/link";
import { Button, buttonClasses } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";

/** Layout-matched placeholder for the whole report while swaps load. */
export function ReportSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading report">
      <div className="space-y-3">
        <Skeleton className="h-5 w-40 rounded-full" />
        <Skeleton className="h-8 w-full max-w-xl" />
        <Skeleton className="h-4 w-64" />
      </div>
      <Card className="space-y-6 p-6 sm:p-7">
        <Skeleton className="h-4 w-44" />
        <Skeleton className="h-12 w-56" />
        <Skeleton className="h-2.5 w-full rounded-full" />
        <div className="grid gap-3 sm:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-8" />
          ))}
        </div>
      </Card>
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[14px] border border-line bg-line md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="space-y-3 bg-panel p-5">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-6 w-16" />
          </div>
        ))}
      </div>
      <Card className="space-y-3 p-6">
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} className="h-9" />
        ))}
      </Card>
    </div>
  );
}

export function NoSwapsState({ wallet, windowDays }: { wallet: string; windowDays: number }) {
  const canWiden = windowDays < 30;
  return (
    <Card>
      <EmptyState
        icon={canWiden ? CalendarSearch : Inbox}
        title={canWiden ? `No swaps in the last ${windowDays} days` : "No DEX trades found for this wallet"}
        actions={
          <>
            {canWiden && (
              <Link href={`/report/${wallet}?days=30`} className={buttonClasses("primary")}>
                Try the last 30 days
              </Link>
            )}
            <Link href="/" className={buttonClasses("secondary")}>
              Try a sample wallet
            </Link>
          </>
        }
      >
        {canWiden
          ? "This wallet didn’t trade on any DEX pool we index during this window. A longer window may find older fills."
          : "We found no swaps by this wallet in the last 30 days on DEX pools indexed by CoinGecko. It may hold tokens without trading, or trade through venues we don’t cover."}
      </EmptyState>
    </Card>
  );
}

export function ReportErrorBanner({ message, onRetry, retryable }: { message: string; onRetry?: () => void; retryable?: boolean }) {
  return (
    <div role="alert" className="flex flex-col gap-3 rounded-xl border border-amber-400/25 bg-amber-400/[0.05] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex gap-3 text-[13px]">
        <TriangleExclamationPoint aria-hidden className="mt-0.5 size-4 shrink-0 text-amber-300" />
        <p className="text-amber-50/90">{message}</p>
      </div>
      {retryable && onRetry && (
        <Button size="sm" onClick={onRetry} className="self-start sm:self-auto">
          Retry
        </Button>
      )}
    </div>
  );
}
