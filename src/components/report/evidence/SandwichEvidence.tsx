import type { Sandwich, SandwichTradeRef } from "@/lib/core/types";
import { amount, integer, pct, usd } from "@/lib/ui/format";
import { cn } from "@/components/ui/cn";
import { SandwichBadge } from "../Badges";
import { tokenSymbol, type TokenMap } from "../Token";
import { AccountLink, Fact, Facts, TxLink } from "./parts";

function Position({ slot, txIndex }: { slot: number; txIndex: number | null }) {
  return (
    <span className="num text-[11px] text-faint">
      slot {integer(slot)}
      {txIndex !== null && <> · #{txIndex} in block</>}
    </span>
  );
}

function AttackerStep({ role, t, tokens }: { role: string; t: SandwichTradeRef; tokens: TokenMap }) {
  return (
    <li className="relative pl-6">
      <span aria-hidden className="absolute left-0 top-1.5 size-2.5 rounded-full bg-rose-400 ring-4 ring-rose-400/15" />
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="text-[13px] font-medium text-rose-200">{role}</span>
        <Position slot={t.slot} txIndex={t.txIndex} />
      </div>
      <p className="num mt-1 text-xs text-muted">
        {amount(t.amountIn)} {tokenSymbol(tokens, t.tokenIn)} → {amount(t.amountOut)} {tokenSymbol(tokens, t.tokenOut)}
      </p>
      <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-faint">
        <span>
          signer <AccountLink address={t.signer} />
        </span>
        <TxLink sig={t.txHash} label="Solscan tx" />
      </p>
    </li>
  );
}

export function SandwichEvidence({ s, inputToken, tokens }: { s: Sandwich; inputToken: string | undefined; tokens: TokenMap }) {
  const sym = inputToken ? tokenSymbol(tokens, inputToken) : "";
  return (
    <div className={cn("rounded-xl border p-4", s.tier === "unverified" ? "border-line bg-panel" : "border-rose-400/20 bg-rose-400/[0.03]")}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <SandwichBadge tier={s.tier} />
        <span className="text-xs text-muted">
          Extraction{" "}
          <span className="num text-[15px] font-semibold text-rose-200">{s.extractionUsd === null ? "—" : `≥ ${usd(s.extractionUsd)}`}</span>
        </span>
      </div>

      <ol className="space-y-4 border-l border-line pl-0 [&>li]:-ml-[5px]">
        <AttackerStep role="Front-run" t={s.front} tokens={tokens} />
        <li className="relative pl-6">
          <span aria-hidden className="absolute left-0 top-1.5 size-2.5 rounded-full bg-fg ring-4 ring-white/10" />
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className="text-[13px] font-medium text-fg">You</span>
            <Position slot={s.victim.slot} txIndex={s.victim.txIndex} />
          </div>
          <p className="mt-1 text-xs">
            <TxLink sig={s.victim.txHash} label="Solscan tx" />
          </p>
        </li>
        <AttackerStep role="Back-run" t={s.back} tokens={tokens} />
      </ol>

      <Facts className="mt-5 border-t border-line pt-4">
        <Fact label="Linked by">{s.linkedBy === "same-signer" ? "Same signer" : "Same program"}</Fact>
        <Fact label="Unwind ratio" hint="back sold ÷ front bought">
          {pct(s.unwindRatio)}
          {s.partial && <span className="text-faint"> · partial</span>}
        </Fact>
        <Fact label="Attacker profit">
          {amount(s.attackerProfitInput)} {sym}
          {s.attackerProfitUsd !== null && <span className="text-faint"> · {usd(s.attackerProfitUsd)}</span>}
        </Fact>
        <Fact label="Other victims in between">{integer(s.coVictims)}</Fact>
        <Fact label="Your share" hint="pro rata by volume">
          {pct(s.victimShare)}
        </Fact>
      </Facts>
      <p className="mt-3 text-[11px] leading-relaxed text-faint">
        {s.tier === "unverified"
          ? "Shown as a lead only; not counted in totals."
          : "Extraction is the attacker's profit × your share — a lower bound on what you lost. It is part of this fill's price cost, not added on top."}
      </p>
    </div>
  );
}
