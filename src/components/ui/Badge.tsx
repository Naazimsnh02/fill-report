import type { HTMLAttributes } from "react";
import { cn } from "./cn";

export type BadgeTone = "neutral" | "accent" | "high" | "medium" | "excluded" | "sandwich" | "warning" | "live";

const TONES: Record<BadgeTone, string> = {
  neutral: "bg-white/[0.05] text-muted ring-white/10",
  accent: "bg-accent-soft text-accent ring-accent/25",
  high: "bg-emerald-400/10 text-emerald-300 ring-emerald-400/25",
  medium: "bg-amber-400/10 text-amber-300 ring-amber-400/25",
  excluded: "bg-zinc-400/10 text-zinc-400 ring-zinc-400/20",
  sandwich: "bg-rose-400/10 text-rose-300 ring-rose-400/25",
  warning: "bg-orange-400/10 text-orange-300 ring-orange-400/25",
  live: "bg-emerald-400/10 text-emerald-300 ring-emerald-400/25",
};

export function Badge({ tone = "neutral", className, ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-4 ring-1 ring-inset",
        TONES[tone],
        className,
      )}
      {...props}
    />
  );
}
