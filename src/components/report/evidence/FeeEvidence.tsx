import type { FeeAnalysis } from "@/lib/core/types";
import { bps, integer, pctFromBps, rawAmount, signedLamports, sol, usd } from "@/lib/ui/format";
import { Badge } from "@/components/ui/Badge";
import { ExternalLink, solscanAccount } from "@/components/ui/ExternalLink";
import { cn } from "@/components/ui/cn";
import { tokenSymbol, type TokenMap } from "../Token";
import { Fact, Facts, firstUrl } from "./parts";

function FeeLine({ label, color, lamports, usdValue, note, muted }: { label: string; color: string; lamports: number; usdValue: number; note?: string; muted?: boolean }) {
  return (
    <tr className={cn("border-t border-line", muted && "text-faint")}>
      <th scope="row" className="py-2 pr-3 text-left font-normal">
        <span className="inline-flex items-center gap-2">
          <span aria-hidden className="size-2 rounded-[2px]" style={{ background: color }} />
          <span className={muted ? "" : "text-muted"}>{label}</span>
        </span>
        {note && <span className="block pl-4 text-[11px] text-faint">{note}</span>}
      </th>
      <td className="num py-2 pr-3 text-right text-xs text-muted">{sol(lamports)}</td>
      <td className={cn("num py-2 text-right", !muted && "text-fg")}>{usd(usdValue)}</td>
    </tr>
  );
}

export function FeeEvidence({ fees, outputToken, tokens }: { fees: FeeAnalysis | null; outputToken: string; tokens: TokenMap }) {
  if (!fees || !fees.available) {
    return <p className="text-xs text-muted">Fee data unavailable{fees?.error ? `: ${fees.error}` : "."} Fees for this fill are not in totals.</p>;
  }
  const f = fees;
  const rec = f.reconciliation;
  const payerNote = f.walletIsFeePayer ? undefined : "paid by another account — not counted";

  return (
    <div className="space-y-5">
      {(!f.walletIsFeePayer || f.failed) && (
        <div className="flex flex-wrap gap-2">
          {f.failed && <Badge tone="warning">Transaction failed — fees still paid</Badge>}
          {!f.walletIsFeePayer && <Badge tone="neutral">Fee payer is not this wallet</Badge>}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[360px] text-[13px]">
          <thead className="text-[11px] text-faint">
            <tr>
              <th scope="col" className="pb-1.5 text-left font-normal">Component</th>
              <th scope="col" className="pb-1.5 pr-3 text-right font-normal">SOL</th>
              <th scope="col" className="pb-1.5 text-right font-normal">USD</th>
            </tr>
          </thead>
          <tbody>
            <FeeLine label="Base fee" color="var(--color-basefee)" lamports={f.baseFeeLamports} usdValue={f.baseFeeUsd} note={payerNote} muted={!f.walletIsFeePayer} />
            <FeeLine label="Priority fee" color="var(--color-priority)" lamports={f.priorityFeeLamports} usdValue={f.priorityFeeUsd} note={payerNote} muted={!f.walletIsFeePayer} />
            {f.tips.map((t, i) => (
              <FeeLine
                key={`${t.account}-${i}`}
                label={`${t.service} ${t.kind === "terminal-fee" ? "fee" : "tip"}`}
                color={t.kind === "terminal-fee" ? "var(--color-terminal)" : "var(--color-tips)"}
                lamports={t.lamports}
                usdValue={f.solUsd !== null ? (t.lamports / 1e9) * f.solUsd : 0}
              />
            ))}
            {f.tips.length === 0 && <FeeLine label="Tips" color="var(--color-tips)" lamports={0} usdValue={0} muted />}
            {rec.otherFeesLamports > 0 && (
              <FeeLine
                label="Terminal & protocol fees"
                color="var(--color-terminal)"
                lamports={rec.otherFeesLamports}
                usdValue={f.solUsd !== null ? (rec.otherFeesLamports / 1e9) * f.solUsd : 0}
                note="SOL that left the wallet in this transaction beyond the swap, network fees and tips"
              />
            )}
          </tbody>
        </table>
      </div>

      {f.tips.length > 0 && (
        <ul className="space-y-1 text-[11px] text-faint">
          {f.tips.map((t, i) => {
            const url = firstUrl(t.source);
            return (
              <li key={`${t.account}-src-${i}`}>
                {t.service} account{" "}
                <ExternalLink href={solscanAccount(t.account)} className="num text-[11px]">
                  {t.account.slice(0, 6)}…
                </ExternalLink>{" "}
                identified from{" "}
                {url ? (
                  <ExternalLink href={url.href} className="text-[11px]">
                    {url.host}
                  </ExternalLink>
                ) : (
                  t.source
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Facts>
        <Fact label="Compute units consumed">{integer(f.computeUnitsConsumed)}</Fact>
        <Fact label="Router">{f.router ?? "Direct / unknown"}</Fact>
        {f.solUsd !== null && <Fact label="SOL price used">{usd(f.solUsd)}</Fact>}
      </Facts>

      <div className="rounded-xl border border-line bg-panel p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">Lamport reconciliation</p>
          <Badge tone={rec.status === "reconciled" || rec.status === "attributed" ? "high" : rec.status === "residual" ? "medium" : "excluded"}>
            {rec.status === "reconciled" ? "Reconciled" : rec.status === "attributed" ? "Accounted for" : rec.status === "residual" ? "Residual" : "Unavailable"}
          </Badge>
        </div>
        <Facts>
          <Fact label="Observed SOL change" hint="lamports">
            {signedLamports(rec.observedDeltaLamports)}
          </Fact>
          <Fact label="Expected from fees, tips, swap, rent" hint="lamports">
            {signedLamports(rec.expectedDeltaLamports)}
          </Fact>
          <Fact label="Rent deposited">{signedLamports(rec.rentDepositedLamports ? -rec.rentDepositedLamports : 0)}</Fact>
          <Fact label="Rent refunded">{signedLamports(rec.rentRefundedLamports)}</Fact>
          <Fact label="Other transfers out">{signedLamports(rec.otherTransfersOutLamports ? -rec.otherTransfersOutLamports : 0)}</Fact>
          <Fact label="Residual">
            <span className={cn(rec.residualLamports !== null && rec.residualLamports !== 0 && "text-amber-300")}>{signedLamports(rec.residualLamports)}</span>
          </Fact>
        </Facts>
        {rec.otherTransfers.length > 0 && (
          <ul className="mt-3 space-y-1 text-[11px] text-faint">
            {rec.otherTransfers.map((t, i) => (
              <li key={`${t.destination}-${i}`}>
                {signedLamports(-t.lamports)} lamports to{" "}
                <ExternalLink href={solscanAccount(t.destination)} className="num text-[11px]">
                  {t.destination.slice(0, 6)}…{t.destination.slice(-4)}
                </ExternalLink>{" "}
                (not a registered tip account; likely a terminal or platform fee)
              </li>
            ))}
          </ul>
        )}
        {rec.note && <p className="mt-3 text-[11px] leading-relaxed text-muted">{rec.note}.</p>}
        {rec.status === "residual" && (
          <p className="mt-3 text-[11px] leading-relaxed text-faint">
            A residual means some SOL movement isn’t explained by known fees, tips, rent or transfers. It is shown, not hidden.
          </p>
        )}
      </div>

      {f.jupiter && (
        <div className="rounded-xl border border-line bg-panel p-4">
          <p className="mb-3 text-[11px] font-medium uppercase tracking-[0.08em] text-faint">Jupiter quote vs received</p>
          <Facts>
            <Fact label="Slippage setting">{pctFromBps(f.jupiter.slippageBps)}</Fact>
            {f.jupiter.platformFeeBps > 0 && <Fact label="Platform fee">{bps(f.jupiter.platformFeeBps)}</Fact>}
            <Fact label="Quoted out">
              {rawAmount(f.jupiter.quotedOutRaw, tokens[outputToken]?.decimals ?? null)} {tokenSymbol(tokens, outputToken)}
            </Fact>
            <Fact label="Received">
              {f.jupiter.receivedOutRaw === null ? "—" : `${rawAmount(f.jupiter.receivedOutRaw, tokens[outputToken]?.decimals ?? null)} ${tokenSymbol(tokens, outputToken)}`}
            </Fact>
            <Fact label="Shortfall vs quote">
              <span className={cn(f.jupiter.shortfallVsQuoteBps !== null && f.jupiter.shortfallVsQuoteBps > 0 && "text-amber-300")}>
                {bps(f.jupiter.shortfallVsQuoteBps)}
              </span>
            </Fact>
          </Facts>
        </div>
      )}

      {f.warnings.length > 0 && (
        <ul className="list-disc space-y-1 pl-4 text-xs text-amber-200/80">
          {f.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
