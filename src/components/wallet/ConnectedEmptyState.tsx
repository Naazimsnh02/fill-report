import { CalendarRange, Eye, Inbox, Sparkles } from "lucide-react";
import Link from "next/link";
import { SAMPLE_WALLETS, sampleHref } from "@/components/landing/sample-wallets";
import { buttonClasses } from "@/components/ui/Button";
import { cn } from "@/components/ui/cn";

/**
 * Shown when a (connected) wallet has no swaps in the selected window.
 * Offers the longer window, a sample wallet, and reassurance that the
 * analysis is read-only and free.
 */
export function ConnectedEmptyState({
  address,
  days = 7,
  isConnectedWallet = true,
  className,
}: {
  address: string;
  days?: 7 | 30;
  /** Wording switches from "your wallet" to "this wallet" when false. */
  isConnectedWallet?: boolean;
  className?: string;
}) {
  const sample = SAMPLE_WALLETS.find((w) => w.address !== address) ?? SAMPLE_WALLETS[0];
  const subject = isConnectedWallet ? "Your wallet" : "This wallet";

  return (
    <section
      aria-labelledby="empty-title"
      className={cn("panel flex flex-col items-center px-6 py-12 text-center sm:px-10 sm:py-14", className)}
    >
      <span className="grid size-12 place-items-center rounded-2xl bg-white/[0.04] ring-1 ring-inset ring-line">
        <Inbox aria-hidden className="size-5 text-muted" />
      </span>
      <h2 id="empty-title" className="mt-5 text-lg font-semibold tracking-tight text-balance">
        {subject} has no swaps in the last {days} days
      </h2>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-muted text-pretty">
        We looked for DEX swaps from{" "}
        <span className="num text-fg" title={address}>
          {address.slice(0, 4)}…{address.slice(-4)}
        </span>{" "}
        and found none in this window, so there&apos;s nothing to measure yet.
      </p>

      <div className="mt-7 flex w-full max-w-sm flex-col gap-2 sm:w-auto sm:max-w-none sm:flex-row sm:justify-center">
        {days === 7 && (
          <Link href={`/report/${address}?days=30`} className={buttonClasses("primary", "md")}>
            <CalendarRange aria-hidden className="size-4" />
            Try 30 days
          </Link>
        )}
        {sample && (
          <Link href={sampleHref(sample, "7")} className={buttonClasses(days === 7 ? "secondary" : "primary", "md")}>
            <Sparkles aria-hidden className="size-4" />
            Try a sample wallet
          </Link>
        )}
      </div>

      <div className="mt-8 flex max-w-md items-start gap-2.5 rounded-xl bg-white/[0.03] px-4 py-3 text-left text-xs leading-relaxed text-muted ring-1 ring-inset ring-line">
        <Eye aria-hidden className="mt-0.5 size-4 shrink-0 text-faint" />
        <p>
          Analysis is read-only and free. We only read public on-chain history; connecting never asks you to sign a
          transaction or spend SOL.
        </p>
      </div>
    </section>
  );
}
