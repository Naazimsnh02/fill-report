import { cn } from "@/components/ui/cn";

/** Text attribution required wherever CoinGecko data is displayed. */
export function CoinGeckoAttribution({ className }: { className?: string }) {
  return (
    <p className={cn("text-[11px] text-faint", className)}>
      Data by{" "}
      <a
        href="https://www.coingecko.com/en/api"
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium text-muted underline-offset-2 hover:text-fg hover:underline"
      >
        CoinGecko API
      </a>
    </p>
  );
}
