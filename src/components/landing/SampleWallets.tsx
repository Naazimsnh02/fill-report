import { ArrowRight } from "lucide-react";
import { shortAddress } from "@/lib/ui/format";
import { SAMPLE_WALLETS, type SampleWallet } from "./sample-wallets";

/** Grid of sample wallets; each one opens its report for the selected window. */
export function SampleWallets({ onPick }: { onPick: (wallet: SampleWallet) => void }) {
  return (
    <div>
      <p className="text-xs font-medium text-faint">Or try a sample wallet</p>
      <ul className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {SAMPLE_WALLETS.map((w) => (
          <li key={w.address}>
            <button
              type="button"
              onClick={() => onPick(w)}
              className="group flex w-full items-center justify-between gap-3 rounded-lg border border-line bg-panel px-3 py-2.5 text-left transition-colors hover:border-line-strong hover:bg-raised"
            >
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-medium text-fg">
                  {w.label}
                  {w.note && <span className="font-normal text-faint"> · {w.note}</span>}
                </span>
                <span className="num block text-xs text-muted" title={w.address}>
                  {shortAddress(w.address, 6)}
                </span>
              </span>
              <ArrowRight aria-hidden className="size-4 shrink-0 text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-fg" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
