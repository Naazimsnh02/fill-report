import type { TokenMeta } from "@/lib/core/types";
import { shortAddress } from "@/lib/ui/format";
import { cn } from "@/components/ui/cn";

export type TokenMap = Record<string, TokenMeta>;

export const tokenSymbol = (tokens: TokenMap, address: string): string => tokens[address]?.symbol ?? shortAddress(address, 4);

export function TokenLogo({ tokens, address, className }: { tokens: TokenMap; address: string; className?: string }) {
  const t = tokens[address];
  const base = cn("inline-block size-4 shrink-0 rounded-full bg-white/10 ring-1 ring-bg", className);
  if (!t?.image) {
    return (
      <span aria-hidden className={cn(base, "grid place-items-center text-[8px] font-semibold uppercase text-muted")}>
        {(t?.symbol ?? address).slice(0, 1)}
      </span>
    );
  }
  // Remote token logos from many hosts: a plain <img> avoids image-optimizer config and extra requests.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={t.image} alt="" width={16} height={16} loading="lazy" decoding="async" className={base} />;
}

/** "BONK → SOL" with logos; multi-hop shows only net in/out. */
export function TokenPair({ tokens, from, to, className }: { tokens: TokenMap; from: string; to: string; className?: string }) {
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5", className)}>
      <span className="flex -space-x-1">
        <TokenLogo tokens={tokens} address={from} />
        <TokenLogo tokens={tokens} address={to} />
      </span>
      <span className="truncate">
        <span title={from}>{tokenSymbol(tokens, from)}</span>
        <span aria-label=" to " className="px-1 text-faint">
          →
        </span>
        <span title={to}>{tokenSymbol(tokens, to)}</span>
      </span>
    </span>
  );
}
