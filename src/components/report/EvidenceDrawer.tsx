"use client";

import type { ReactNode } from "react";
import type { LegAnalysis, SwapAnalysis, SwapShape } from "@/lib/core/types";
import { amount, bps, shortAddress, usd, utc } from "@/lib/ui/format";
import { CoinGeckoAttribution } from "@/components/brand/CoinGeckoAttribution";
import { CopyButton } from "@/components/ui/CopyButton";
import { Drawer } from "@/components/ui/Drawer";
import { ExternalLink, solscanTx } from "@/components/ui/ExternalLink";
import { cn } from "@/components/ui/cn";
import { ConfidenceBadge } from "./Badges";
import { FeeEvidence } from "./evidence/FeeEvidence";
import { HopEvidence } from "./evidence/HopEvidence";
import { Fact, Facts, Section } from "./evidence/parts";
import { SandwichEvidence } from "./evidence/SandwichEvidence";
import { rowBandBps, rowFeesUsd } from "./metrics";
import { tokenSymbol, TokenPair, type TokenMap } from "./Token";

const SHAPE: Record<SwapShape, string> = {
  simple: "Single hop",
  split: "Split across pools",
  multi: "Multi-hop route",
  cyclic: "Cyclic (same token in and out)",
};

export type CandleChartSlot = ReactNode | ((leg: LegAnalysis) => ReactNode);

function Body({ row, tokens, candleChartSlot }: { row: SwapAnalysis; tokens: TokenMap; candleChartSlot?: CandleChartSlot }) {
  const { swap } = row;
  const inSym = tokenSymbol(tokens, swap.inputToken);
  const outSym = tokenSymbol(tokens, swap.outputToken);
  const band = rowBandBps(row);
  const fees = rowFeesUsd(row);
  const legById = new Map(swap.legs.map((l) => [l.id, l]));

  return (
    <div>
      <Section title="Summary">
        <div className="mb-4 grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-line bg-panel p-3.5">
            <p className="text-[11px] text-faint">You spent</p>
            <p className="num mt-1 truncate text-[15px] text-fg">
              {amount(swap.inputAmount)} <span className="text-muted">{inSym}</span>
            </p>
          </div>
          <div className="rounded-xl border border-line bg-panel p-3.5">
            <p className="text-[11px] text-faint">You received</p>
            <p className="num mt-1 truncate text-[15px] text-fg">
              {amount(swap.outputAmount)} <span className="text-muted">{outSym}</span>
            </p>
          </div>
        </div>
        <Facts>
          <Fact label="Notional">{usd(swap.notionalUsd)}</Fact>
          <Fact label="Price cost vs pre-trade">
            <span className={cn(row.priceCostUsd !== null && row.priceCostUsd < 0 && "text-emerald-300")}>{usd(row.priceCostUsd)}</span>
            {row.priceBandUsd !== null && row.priceBandUsd > 0 && <span className="text-faint"> ± {usd(row.priceBandUsd)}</span>}
          </Fact>
          <Fact label="In bps">
            {bps(row.priceCostBps)}
            {band !== null && band > 0 && <span className="text-faint"> ± {band.toFixed(1)}</span>}
          </Fact>
          {row.sandwichUsd > 0 && (
            <Fact label="of which sandwich" hint="lower bound">
              <span className="text-rose-300">{usd(row.sandwichUsd)}</span>
            </Fact>
          )}
          <Fact label="Fees + tips borne by you">{usd(fees)}</Fact>
          <Fact label="Swap shape">
            <span className="font-sans">{SHAPE[swap.shape]}</span>
          </Fact>
          <Fact label="Time">{utc(swap.timestamp)}</Fact>
          <Fact label="Transaction">
            <span className="inline-flex items-center gap-1">
              <ExternalLink href={solscanTx(swap.txHash)} className="num text-xs" title={swap.txHash}>
                {shortAddress(swap.txHash, 8)} on Solscan
              </ExternalLink>
              <CopyButton value={swap.txHash} label="Copy transaction signature" />
            </span>
          </Fact>
        </Facts>
      </Section>

      <Section title="Confidence" aside={<ConfidenceBadge row={row} withTooltip={false} />}>
        {row.included ? (
          <p className="text-[13px] leading-relaxed text-muted">
            Every hop has a {row.confidence === "high" ? "fresh two-sided" : "usable"} pre-trade reference, so this fill’s price cost is counted in totals.
          </p>
        ) : (
          <div className="rounded-xl border border-line bg-white/[0.02] p-4">
            <p className="text-[13px] font-medium text-fg">Excluded from totals</p>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-muted">
              {(row.exclusionReasons.length ? row.exclusionReasons : ["Not enough evidence for a reliable benchmark"]).map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            {row.sandwichUsd > 0 && (
              <p className="mt-3 text-xs text-muted">Sandwich extraction is still counted: it is measured from the attacker’s trades, not the benchmark.</p>
            )}
          </div>
        )}
      </Section>

      <Section title={row.legs.length > 1 ? `Hops (${row.legs.length})` : "Hop"}>
        <div className="space-y-8">
          {row.legs.map((a, i) => (
            <HopEvidence
              key={a.legId}
              index={i}
              total={row.legs.length}
              analysis={a}
              leg={legById.get(a.legId)}
              tokens={tokens}
              candleChart={typeof candleChartSlot === "function" ? candleChartSlot(a) : candleChartSlot}
            />
          ))}
          {row.legs.length === 0 && <p className="text-xs text-muted">No analysable hops in this transaction.</p>}
        </div>
      </Section>

      {row.sandwiches.length > 0 && (
        <Section title="Sandwich evidence">
          <div className="space-y-4">
            {row.sandwiches.map((s) => (
              <SandwichEvidence key={`${s.legId}-${s.front.txHash}`} s={s} inputToken={legById.get(s.legId)?.fromToken} tokens={tokens} />
            ))}
          </div>
        </Section>
      )}

      <Section title="Fees & tips">
        <FeeEvidence fees={row.fees} outputToken={swap.outputToken} tokens={tokens} />
      </Section>

      <div className="border-t border-line pt-4">
        <CoinGeckoAttribution />
      </div>
    </div>
  );
}

/** The proof behind one fill: reference trades, cross-check, sandwich timeline and lamport reconciliation. */
export function EvidenceDrawer({
  row,
  tokens,
  onClose,
  candleChartSlot,
}: {
  row: SwapAnalysis | null;
  tokens: TokenMap;
  onClose: () => void;
  /** A node, or a per-hop render function (e.g. a CandleChart for that hop's cross-check pool). */
  candleChartSlot?: CandleChartSlot;
}) {
  return (
    <Drawer
      open={row !== null}
      onClose={onClose}
      title={row ? <TokenPair tokens={tokens} from={row.swap.inputToken} to={row.swap.outputToken} /> : "Evidence"}
      description={row ? `Evidence for this fill · ${utc(row.swap.timestamp)}` : undefined}
    >
      {row && <Body row={row} tokens={tokens} candleChartSlot={candleChartSlot} />}
    </Drawer>
  );
}
