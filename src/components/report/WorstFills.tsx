import type { SwapAnalysis } from "@/lib/core/types";
import { bps, usd } from "@/lib/ui/format";
import { Card, CardHeader } from "@/components/ui/Card";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { SandwichBadge } from "./Badges";
import { rowCountedUsd, topSandwichTier } from "./metrics";
import { TokenPair, type TokenMap } from "./Token";

export function WorstFills({
  txs,
  rowsByTx,
  tokens,
  onSelect,
}: {
  txs: string[];
  rowsByTx: Map<string, SwapAnalysis>;
  tokens: TokenMap;
  onSelect: (tx: string) => void;
}) {
  const rows = txs.map((t) => rowsByTx.get(t)).filter((r): r is SwapAnalysis => r !== undefined);
  return (
    <Card aria-labelledby="worst-heading">
      <CardHeader id="worst-heading" title="Worst fills" description="Largest counted cost: price impact on included fills plus sandwich extraction." />
      {rows.length === 0 ? (
        <p className="px-6 py-8 text-center text-[13px] text-faint">No costly fills yet.</p>
      ) : (
        <ol className="mt-3 divide-y divide-line border-t border-line">
          {rows.map((r, i) => {
            const tier = topSandwichTier(r);
            return (
              <li key={r.swap.txHash}>
                <button
                  type="button"
                  onClick={() => onSelect(r.swap.txHash)}
                  className="flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-white/[0.025] sm:px-6"
                >
                  <span className="num w-5 shrink-0 text-xs text-faint">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-[13px] text-fg">
                      <TokenPair tokens={tokens} from={r.swap.inputToken} to={r.swap.outputToken} />
                      {tier && tier !== "unverified" && <SandwichBadge tier={tier} focusable={false} />}
                    </span>
                    <span className="mt-0.5 flex gap-2 text-[11px] text-faint">
                      <RelativeTime sec={r.swap.timestamp} focusable={false} />
                      <span>·</span>
                      <span className="num">{usd(r.swap.notionalUsd, { compact: true })} size</span>
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="num block text-[13px] font-medium text-fg">{usd(rowCountedUsd(r))}</span>
                    <span className="num block text-[11px] text-faint">{bps(r.priceCostBps)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
