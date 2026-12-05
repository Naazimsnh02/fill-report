import Link from "next/link";
import { cn } from "@/components/ui/cn";

/** Mark: a fill bar against a reference line — the gap is the cost. */
function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className}>
      <rect x="1" y="1" width="22" height="22" rx="6" className="fill-accent/15 stroke-accent/40" strokeWidth="1" />
      <path d="M6 8.5h12" className="stroke-fg/50" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="1.5 2" />
      <rect x="6" y="11" width="8" height="2.5" rx="1.25" className="fill-accent" />
      <rect x="15.5" y="11" width="2.5" height="2.5" rx="1.25" className="fill-rose-400" />
      <rect x="6" y="15.5" width="12" height="2.5" rx="1.25" className="fill-fg/20" />
    </svg>
  );
}

export function Logo({ className, href = "/" }: { className?: string; href?: string }) {
  return (
    <Link href={href} aria-label="Fill Report home" className={cn("inline-flex items-center gap-2 rounded-md", className)}>
      <Mark className="size-6" />
      <span className="text-[15px] font-semibold tracking-tight text-fg">
        Fill<span className="text-muted">Report</span>
      </span>
    </Link>
  );
}
