import { ArrowUpRight } from "lucide-react";
import type { AnchorHTMLAttributes } from "react";
import { cn } from "./cn";

export const solscanTx = (sig: string) => `https://solscan.io/tx/${sig}`;
export const solscanAccount = (addr: string) => `https://solscan.io/account/${addr}`;
export const geckoPool = (pool: string) => `https://www.geckoterminal.com/solana/pools/${pool}`;

/** Opens in a new tab with a visible arrow and a screen-reader hint. */
export function ExternalLink({
  href,
  children,
  className,
  icon = true,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; icon?: boolean }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "inline-flex items-center gap-0.5 text-muted underline-offset-2 transition-colors hover:text-fg hover:underline",
        className,
      )}
      {...props}
    >
      {children}
      {icon && <ArrowUpRight aria-hidden className="size-3 shrink-0 opacity-70" />}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
