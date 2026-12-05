import { Check, X } from "lucide-react";
import type { ReactNode } from "react";
import type { Leg, LegAnalysis, LegReference } from "@/lib/core/types";
import { amount, bps, bpsNumber, integer, rate, usd, utc } from "@/lib/ui/format";
import { Badge } from "@/components/ui/Badge";
import { ExternalLink, geckoPool } from "@/components/ui/ExternalLink";
import { cn } from "@/components/ui/cn";
import { tokenSymbol, type TokenMap } from "../Token";
import { Fact, Facts, TxLink } from "./parts";

const METHOD: Record<LegReference["method"], { label: string; detail: string }> = {
  "two-sided-mid": {
    label: "Two-sided pre-trade mid",
    detail: "Median of the latest buys and sells by other traders in this pool, from slots strictly before yours. Averaging both sides removes the LP-fee bounce.",
  },
  "one-sided-same": {
    label: "Same-direction trades only",
    detail: "Only trades in your direction happened just before you, so the reference already includes the pool fee and may understate your cost.",
  },
  "one-sided-opposite": {
    label: "Opposite-direction trades only",
    detail: "Only trades in the opposite direction happened just before you, so the reference is on the far side of the pool fee and may overstate your cost.",
  },
  none: {
    label: "No usable reference",
    detail: "No other trades in this pool shortly before your fill, so there is no fair benchmark. This hop is excluded from totals.",
  },
};

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-panel p-4">
      <p className="mb-3 text-[11px] font-medium uppercase tracking-[0.08em] text-faint">{title}</p>
      {children}
    </div>
  );
}

export function HopEvidence({
  index,
  total,
  analysis,
  leg,
  tokens,
  candleChart,
}: {
  index: number;
  total: number;
  analysis: LegAnalysis;
  leg: Leg | undefined;
  tokens: TokenMap;
  candleChart?: ReactNode;
}) {
  const a = analysis;
  const ref = a.reference;
  const from = leg ? tokenSymbol(tokens, leg.fromToken) : "in";
  const to = leg ? tokenSymbol(tokens, leg.toToken) : "out";
  const unit = `${to} per ${from}`;
  const method = METHOD[ref.method];
  const cc = a.crossCheck;

  return (
    <article className="space-y-3">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-[13px]">
          {total > 1 && <span className="num text-xs text-faint">Hop {index + 1}/{total}</span>}
          <span className="font-medium text-fg">
            {from} → {to}
          </span>
          <span className="text-muted">on</span>
          <ExternalLink href={geckoPool(a.pool)} className="text-[13px]">
            {a.dex}
          </ExternalLink>
        </div>
        <Badge tone={a.confidence === "high" ? "high" : a.confidence === "medium" ? "medium" : "excluded"}>
          {a.confidence === "low" ? "Low · excluded" : a.confidence === "high" ? "High" : "Medium"}
        </Badge>
      </header>

      {leg && (
        <p className="num text-xs text-muted">
          {amount(leg.fromAmount)} {from} → {amount(leg.toAmount)} {to}
          {leg.volumeUsd !== null && <span className="text-faint"> · {usd(leg.volumeUsd)}</span>}
        </p>
      )}

      <Block title="Reference price">
        <p className="text-[13px] font-medium text-fg">{method.label}</p>
        <p className="mt-1 text-xs leading-relaxed text-muted">{method.detail}</p>
        <Facts className="mt-4">
          <Fact label="Reference rate" hint={unit}>
            {rate(ref.rate)}
            {ref.bandBps !== null && <span className="ml-1 text-[11px] text-faint">±{bpsNumber(ref.bandBps)} bps</span>}
          </Fact>
          <Fact label="Your realised rate" hint={unit}>
            {rate(a.realisedRate)}
          </Fact>
          <Fact label="Reference age">
            {ref.ageSlots === null ? "—" : `${integer(ref.ageSlots)} slots`}
            {ref.ageSeconds !== null && <span className="text-faint"> · {ref.ageSeconds}s</span>}
          </Fact>
          <Fact label="Pool trades in prior 60s">{integer(ref.tradesPrior60s)}</Fact>
          <Fact label="Eligible trades" hint="strictly earlier slots only">
            slot &lt; {integer(ref.cutoffSlot)}
          </Fact>
        </Facts>

        {ref.evidence.length > 0 && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[380px] text-xs">
              <caption className="pb-2 text-left text-[11px] text-faint">Trades used as evidence</caption>
              <thead className="text-[11px] text-faint">
                <tr>
                  <th scope="col" className="pb-1.5 text-left font-normal">Side</th>
                  <th scope="col" className="pb-1.5 text-right font-normal">Slot</th>
                  <th scope="col" className="pb-1.5 text-right font-normal">Rate</th>
                  <th scope="col" className="pb-1.5 text-right font-normal">Size</th>
                  <th scope="col" className="pb-1.5 text-right font-normal">Tx</th>
                </tr>
              </thead>
              <tbody>
                {ref.evidence.map((e) => (
                  <tr key={e.txHash} className="border-t border-line">
                    <td className="py-1.5 text-muted">{e.side === "same" ? "Same dir." : "Opposite"}</td>
                    <td className="num py-1.5 text-right text-muted">{integer(e.slot)}</td>
                    <td className="num py-1.5 text-right text-fg">{rate(e.rate)}</td>
                    <td className="num py-1.5 text-right text-muted">{usd(e.volumeUsd, { compact: true })}</td>
                    <td className="py-1.5 text-right">
                      <TxLink sig={e.txHash} label="Solscan" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Block>

      <Block title="Cost of this hop">
        <Facts>
          <Fact label="vs reference">
            <span className={cn(a.costBps !== null && a.costBps < 0 && "text-emerald-300")}>{bps(a.costBps)}</span>
          </Fact>
          <Fact label="In USD">
            <span className={cn(a.costUsd !== null && a.costUsd < 0 && "text-emerald-300")}>{usd(a.costUsd)}</span>
          </Fact>
          {a.costInputUnits !== null && (
            <Fact label={`In ${from}`}>
              {amount(a.costInputUnits)} {from}
            </Fact>
          )}
        </Facts>
        {a.costBps !== null && a.costBps < 0 && (
          <p className="mt-3 text-xs text-emerald-300/90">Negative cost: this hop filled better than the pre-trade price (price improvement).</p>
        )}
      </Block>

      {candleChart && <Block title="Price around the fill">{candleChart}</Block>}

      <Block title="Sanity check: independent pool">
        {cc ? (
          <>
            <Facts>
              <Fact label="Pool">
                <ExternalLink href={geckoPool(cc.pool)} className="text-xs">
                  {cc.dex ?? "Pool"}
                </ExternalLink>
              </Fact>
              <Fact label="15s candle start">{utc(cc.candleStart)}</Fact>
              <Fact label="Candle close">{usd(cc.candleCloseUsd)}</Fact>
              <Fact label="Implied by our reference">{usd(cc.impliedUsd)}</Fact>
              <Fact label="Difference">{bps(cc.diffBps)}</Fact>
              <Fact label="Within tolerance">
                {cc.agrees ? (
                  <span className="inline-flex items-center gap-1 text-emerald-300">
                    <Check aria-hidden className="size-3.5" /> Yes
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-rose-300">
                    <X aria-hidden className="size-3.5" /> No
                  </span>
                )}
              </Fact>
            </Facts>
          </>
        ) : (
          <p className="text-xs text-muted">No independent pool had a fresh 15 s candle at this time. The sanity check catches gross errors (wrong pool, bad prints); it is not a second benchmark.</p>
        )}
      </Block>

      {a.reasons.length > 0 && (
        <ul className="list-disc space-y-1 pl-4 text-xs text-muted">
          {a.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}
    </article>
  );
}
