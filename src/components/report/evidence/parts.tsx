import type { ReactNode } from "react";
import { shortAddress } from "@/lib/ui/format";
import { ExternalLink, solscanAccount, solscanTx } from "@/components/ui/ExternalLink";
import { cn } from "@/components/ui/cn";

export function Section({ title, aside, children, className }: { title: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("border-t border-line py-6 first:border-t-0 first:pt-0", className)}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-faint">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Two-column definition list; values are right-aligned tabular figures. */
export function Facts({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn("grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 text-[13px]", className)}>{children}</dl>;
}

export function Fact({ label, children, hint }: { label: ReactNode; children: ReactNode; hint?: ReactNode }) {
  return (
    <>
      <dt className="min-w-0 text-muted">
        {label}
        {hint && <span className="block text-[11px] text-faint">{hint}</span>}
      </dt>
      <dd className="num min-w-0 text-right text-fg">{children}</dd>
    </>
  );
}

export function TxLink({ sig, label }: { sig: string; label?: string }) {
  return (
    <ExternalLink href={solscanTx(sig)} className="num text-xs" title={sig}>
      {label ?? shortAddress(sig, 6)}
    </ExternalLink>
  );
}

export function AccountLink({ address, label }: { address: string; label?: string }) {
  return (
    <ExternalLink href={solscanAccount(address)} className="num text-xs" title={address}>
      {label ?? shortAddress(address, 4)}
    </ExternalLink>
  );
}

/** Extracts the first URL (and its host) from a free-text source note. */
export function firstUrl(s: string): { href: string; host: string } | null {
  const href = s.match(/https?:\/\/[^\s)]+/)?.[0];
  if (!href) return null;
  try {
    return { href, host: new URL(href).hostname };
  } catch {
    return null;
  }
}
