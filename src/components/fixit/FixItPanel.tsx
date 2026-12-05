"use client";

import { base64 } from "@scure/base";
import {
  ArrowRight,
  CircleAlert,
  CircleCheck,
  CircleX,
  FlaskConical,
  Info,
  RefreshCw,
  Route,
  ShieldCheck,
  Wallet as WalletIcon,
} from "lucide-react";
import { useCallback, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { cn } from "@/components/ui/cn";
import { Spinner } from "@/components/ui/Spinner";
import { useOptionalWallet } from "@/components/wallet/WalletProvider";
import { amount, usd } from "@/lib/ui/format";

/* ------------------------------------------------------------------ */
/* /api/fix response types (mirrors src/app/api/fix/route.ts)          */
/* ------------------------------------------------------------------ */

interface BalanceChange {
  mint: string;
  label: "SOL" | "token";
  accounts: string[];
  decimals: number;
  before: string;
  after: string;
  delta: string;
}
interface Simulated {
  status: "simulated";
  label: string;
  sizing: { requestedUi: string | null; holdingUi: string; capUi: string; usedUi: string; sizedDown: boolean };
  quote: { inAmountUi: string; outAmountUi: string; minOutUi: string; priceImpactPct: number; routeLabels: string[]; slippageBps: number };
  build: { prioritizationFeeLamports: number | null; computeUnitLimit: number | null };
  simulation: {
    ok: boolean;
    err: string | null;
    unitsConsumed: number | null;
    balanceChanges: BalanceChange[];
    routerOut: { mint: string; amountUi: string } | null;
    notes: string[];
    logsExcerpt: string[];
  };
  txBase64: string;
  simulatedAt: string;
}
interface NoBalance {
  status: "no_balance";
  message: string;
  solBalanceUi: string;
  suggestion: { inputMint: string; outputMint: string; inputSymbol: string; outputSymbol: string; amountUi: string } | null;
}
type FixResponse = Simulated | NoBalance;

export interface FixItPair {
  inputMint: string;
  outputMint: string;
  inputSymbol: string;
  outputSymbol: string;
  typicalAmountUi?: string;
}

const SOL_USDC: FixItPair = {
  inputMint: "So11111111111111111111111111111111111111112",
  outputMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  inputSymbol: "SOL",
  outputSymbol: "USDC",
  typicalAmountUi: "0.01",
};

type State =
  | { kind: "idle" }
  | { kind: "loading"; pair: FixItPair }
  | { kind: "error"; message: string; pair: FixItPair }
  | { kind: "done"; data: FixResponse; pair: FixItPair };

type ReviewState = { kind: "idle" } | { kind: "waiting" } | { kind: "approved" } | { kind: "rejected"; message: string };

const pctText = (bps: number) => `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : bps % 10 === 0 ? 1 : 2)}%`;

/**
 * "Fix it": quote + build + SIMULATE a Jupiter swap at the recommended
 * slippage cap. Nothing is signed or sent. If the viewer has this wallet
 * connected, they may optionally open the transaction in their wallet for its
 * own preview; any signature is discarded immediately.
 */
export function FixItPanel({
  wallet,
  connectedWallet,
  recommendedSlippageBps,
  pair,
  wouldHaveReverted,
  className,
}: {
  wallet: string;
  connectedWallet?: string | null;
  recommendedSlippageBps: number;
  pair?: FixItPair;
  wouldHaveReverted?: { count: number; savedUsd: number };
  className?: string;
}) {
  const walletCtx = useOptionalWallet();
  const [state, setState] = useState<State>({ kind: "idle" });
  const [review, setReview] = useState<ReviewState>({ kind: "idle" });
  const slippageBps = Math.min(3000, Math.max(10, Math.round(recommendedSlippageBps)));
  const basePair = pair ?? SOL_USDC;

  const run = useCallback(
    async (p: FixItPair, amountUi?: string) => {
      setReview({ kind: "idle" });
      setState({ kind: "loading", pair: p });
      try {
        const res = await fetch("/api/fix", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ wallet, inputMint: p.inputMint, outputMint: p.outputMint, amountUi: amountUi ?? p.typicalAmountUi, slippageBps }),
        });
        const j = (await res.json().catch(() => null)) as (FixResponse & { error?: string }) | null;
        if (!res.ok || !j || !("status" in j)) {
          setState({ kind: "error", pair: p, message: j?.error ?? `The simulation service returned ${res.status}.` });
          return;
        }
        setState({ kind: "done", data: j, pair: p });
      } catch {
        setState({ kind: "error", pair: p, message: "Network error. Check your connection and try again." });
      }
    },
    [wallet, slippageBps],
  );

  const symbolFor = (mint: string, p: FixItPair, label: BalanceChange["label"]) =>
    label === "SOL" ? "SOL" : mint === p.inputMint ? p.inputSymbol : mint === p.outputMint ? p.outputSymbol : `${mint.slice(0, 4)}…`;

  const canReview =
    !!walletCtx &&
    !!connectedWallet &&
    connectedWallet === wallet &&
    walletCtx.address === wallet &&
    walletCtx.canSignTransaction;

  const reviewInWallet = async (txB64: string) => {
    if (!walletCtx) return;
    setReview({ kind: "waiting" });
    try {
      const signed = await walletCtx.signTransaction(base64.decode(txB64));
      // Discard: wipe the signed bytes and never send them anywhere.
      signed.fill(0);
      setReview({ kind: "approved" });
    } catch (err) {
      const msg = (err as Error)?.message ?? "";
      setReview({
        kind: "rejected",
        message: /reject|declin|cancel|denied/i.test(msg) ? "You declined in the wallet. Nothing happened." : `The wallet couldn't open it: ${msg.slice(0, 120) || "unknown error"}.`,
      });
    }
  };

  return (
    <section aria-labelledby="fixit-title" className={cn("panel overflow-hidden", className)}>
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5 sm:px-6">
        <div className="min-w-0">
          <h2 id="fixit-title" className="flex items-center gap-2 text-sm font-semibold tracking-tight">
            <FlaskConical aria-hidden className="size-4 text-accent" />
            Fix it: try the recommended cap
          </h2>
          <p className="mt-1 max-w-prose text-[13px] leading-relaxed text-muted">
            Set slippage to <span className="num font-medium text-fg">{pctText(slippageBps)}</span> ({slippageBps} bps) for{" "}
            {basePair.inputSymbol} → {basePair.outputSymbol}. We build the real Jupiter transaction for this wallet and simulate it against
            mainnet. Free, and nothing is signed or sent.
          </p>
        </div>
        <Badge tone="warning" className="uppercase tracking-wide">
          Simulation only
        </Badge>
      </div>

      {wouldHaveReverted && wouldHaveReverted.count > 0 && (
        <div className="mx-5 mt-4 flex items-start gap-2.5 rounded-xl bg-emerald-400/[0.06] px-4 py-3 text-[13px] leading-relaxed ring-1 ring-inset ring-emerald-400/20 sm:mx-6">
          <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-emerald-300" />
          <p className="text-muted">
            At this cap, <span className="num font-medium text-fg">{wouldHaveReverted.count}</span> of your past fills would have reverted
            instead of filling badly, keeping about <span className="num font-medium text-emerald-300">{usd(wouldHaveReverted.savedUsd)}</span>{" "}
            (you&apos;d have paid only the network fee on each).
          </p>
        </div>
      )}

      <div className="px-5 pb-5 pt-4 sm:px-6">
        {state.kind === "idle" && (
          <Button variant="primary" onClick={() => run(basePair)}>
            <FlaskConical aria-hidden className="size-4" />
            Build &amp; simulate
          </Button>
        )}

        {state.kind === "loading" && (
          <div aria-live="polite" className="space-y-3">
            <div className="flex items-center gap-2 text-sm text-muted">
              <Spinner label="Simulating" /> Quoting on Jupiter, building the transaction and simulating it…
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-16 animate-pulse rounded-xl bg-white/[0.04] motion-reduce:animate-none" />
              ))}
            </div>
          </div>
        )}

        {state.kind === "error" && (
          <div role="alert" className="flex flex-col items-start gap-3 rounded-xl bg-rose-400/[0.06] p-4 ring-1 ring-inset ring-rose-400/20">
            <p className="flex items-start gap-2 text-sm text-rose-200">
              <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
              {state.message}
            </p>
            <Button size="sm" onClick={() => run(state.pair)}>
              <RefreshCw aria-hidden className="size-3.5" /> Try again
            </Button>
          </div>
        )}

        {state.kind === "done" && state.data.status === "no_balance" && (
          <NoBalanceView data={state.data} pair={state.pair} onSuggest={(s) => run(s, s.typicalAmountUi)} />
        )}

        {state.kind === "done" && state.data.status === "simulated" && (
          <SimulatedView
            data={state.data}
            pair={state.pair}
            symbolFor={symbolFor}
            onRerun={() => run(state.pair)}
            review={review}
            canReview={canReview}
            onReview={() => reviewInWallet((state.data as Simulated).txBase64)}
          />
        )}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function NoBalanceView({ data, pair, onSuggest }: { data: NoBalance; pair: FixItPair; onSuggest: (p: FixItPair) => void }) {
  const s = data.suggestion;
  return (
    <div className="rounded-xl bg-white/[0.03] p-4 ring-1 ring-inset ring-line">
      <p className="flex items-start gap-2 text-sm font-medium">
        <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
        This wallet holds no {pair.inputSymbol} right now
      </p>
      <p className="mt-1.5 pl-6 text-[13px] leading-relaxed text-muted">
        A simulation spends the input token from the wallet, so it needs some {pair.inputSymbol} to run. Nothing was quoted or simulated.
      </p>
      {s ? (
        <div className="mt-3 pl-6">
          <Button
            size="sm"
            variant="primary"
            onClick={() =>
              onSuggest({ inputMint: s.inputMint, outputMint: s.outputMint, inputSymbol: s.inputSymbol, outputSymbol: s.outputSymbol, typicalAmountUi: s.amountUi })
            }
          >
            Simulate {s.amountUi} {s.inputSymbol} → {s.outputSymbol} instead
            <ArrowRight aria-hidden className="size-3.5" />
          </Button>
          <p className="mt-2 text-xs text-faint">Uses the SOL this wallet already holds ({amount(data.solBalanceUi)} SOL). Still simulated, still free.</p>
        </div>
      ) : (
        <p className="mt-2 pl-6 text-xs text-faint">The wallet also lacks enough SOL for a fallback SOL → USDC simulation.</p>
      )}
    </div>
  );
}

function Stat({ label, value, sub, title }: { label: string; value: string; sub?: string; title?: string }) {
  return (
    <div className="rounded-xl bg-white/[0.03] px-3.5 py-3 ring-1 ring-inset ring-line">
      <div className="text-[11px] uppercase tracking-wide text-faint">{label}</div>
      <div className="num mt-1 truncate text-base font-medium text-fg" title={title}>
        {value}
      </div>
      {sub && <div className="mt-0.5 text-xs text-muted">{sub}</div>}
    </div>
  );
}

function SimulatedView({
  data,
  pair,
  symbolFor,
  onRerun,
  review,
  canReview,
  onReview,
}: {
  data: Simulated;
  pair: FixItPair;
  symbolFor: (mint: string, p: FixItPair, label: BalanceChange["label"]) => string;
  onRerun: () => void;
  review: ReviewState;
  canReview: boolean;
  onReview: () => void;
}) {
  const { quote, simulation: sim, sizing } = data;
  const signed = (s: string) => (s.startsWith("-") ? `−${amount(s.slice(1))}` : `+${amount(s)}`);

  return (
    <div className="space-y-4">
      {/* Prominent SIMULATED banner */}
      <div className="flex items-center gap-2 rounded-lg border border-dashed border-amber-400/40 bg-amber-400/[0.06] px-3 py-2 text-xs font-medium uppercase tracking-wide text-amber-200">
        <FlaskConical aria-hidden className="size-3.5" />
        Simulated — nothing was signed or sent
      </div>

      {sizing.sizedDown && (
        <p className="text-xs text-muted">
          Sized down to <span className="num text-fg">{amount(sizing.usedUi)}</span> {pair.inputSymbol} (half of the current holding) from the
          requested <span className="num">{amount(sizing.requestedUi)}</span>.
        </p>
      )}

      {/* Quote */}
      <div className="grid gap-2 sm:grid-cols-3">
        <Stat label="You send" value={`${amount(quote.inAmountUi)} ${pair.inputSymbol}`} title={quote.inAmountUi} />
        <Stat
          label="Expected out"
          value={`${amount(quote.outAmountUi)} ${pair.outputSymbol}`}
          title={quote.outAmountUi}
          sub={`Price impact ${quote.priceImpactPct < 0.01 ? "<0.01" : quote.priceImpactPct.toFixed(2)}%`}
        />
        <Stat
          label={`Minimum at ${pctText(quote.slippageBps)} cap`}
          value={`${amount(quote.minOutUi)} ${pair.outputSymbol}`}
          title={quote.minOutUi}
          sub="Below this, the swap reverts"
        />
      </div>
      <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
        <Route aria-hidden className="size-3.5" /> Route:
        {quote.routeLabels.map((l, i) => (
          <span key={l} className="inline-flex items-center gap-1.5">
            {i > 0 && <ArrowRight aria-hidden className="size-3 text-faint" />}
            <span className="rounded bg-white/[0.05] px-1.5 py-0.5 text-fg">{l}</span>
          </span>
        ))}
        <span className="text-faint">via Jupiter</span>
      </p>

      {/* Simulation outcome */}
      <div
        className={cn(
          "rounded-xl p-4 ring-1 ring-inset",
          sim.ok ? "bg-emerald-400/[0.05] ring-emerald-400/20" : "bg-rose-400/[0.06] ring-rose-400/20",
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-sm font-medium">
            {sim.ok ? <CircleCheck aria-hidden className="size-4 text-emerald-300" /> : <CircleX aria-hidden className="size-4 text-rose-300" />}
            {sim.ok ? "Simulation succeeded" : "Simulation failed"}
          </p>
          {sim.unitsConsumed != null && (
            <span className="num text-xs text-muted">{sim.unitsConsumed.toLocaleString("en-US")} CU</span>
          )}
        </div>
        {!sim.ok && sim.err && <p className="mt-1.5 text-[13px] leading-relaxed text-rose-200">{sim.err}</p>}
        {sim.ok && sim.routerOut && (
          <p className="mt-1.5 text-[13px] text-muted">
            Jupiter program returned <span className="num text-fg">{amount(sim.routerOut.amountUi)}</span> {pair.outputSymbol}, which clears the
            minimum of <span className="num">{amount(quote.minOutUi)}</span>.
          </p>
        )}

        {sim.ok && sim.balanceChanges.length > 0 && (
          <table className="mt-3 w-full text-left text-[13px]">
            <caption className="sr-only">Simulated balance changes</caption>
            <thead>
              <tr className="text-[11px] uppercase tracking-wide text-faint">
                <th scope="col" className="pb-1.5 font-normal">Token</th>
                <th scope="col" className="pb-1.5 text-right font-normal">Before</th>
                <th scope="col" className="pb-1.5 text-right font-normal">After</th>
                <th scope="col" className="pb-1.5 text-right font-normal">Change</th>
              </tr>
            </thead>
            <tbody className="num">
              {sim.balanceChanges.map((b) => (
                <tr key={b.mint + b.label} className="border-t border-line">
                  <th scope="row" className="py-1.5 font-sans font-medium text-fg">
                    {symbolFor(b.mint, pair, b.label)}
                  </th>
                  <td className="py-1.5 text-right text-muted" title={b.before}>{amount(b.before)}</td>
                  <td className="py-1.5 text-right text-muted" title={b.after}>{amount(b.after)}</td>
                  <td
                    className={cn("py-1.5 text-right", b.delta.startsWith("-") ? "text-rose-300" : b.delta === "0" ? "text-muted" : "text-emerald-300")}
                    title={b.delta}
                  >
                    {b.delta === "0" ? "0" : signed(b.delta)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {sim.notes.length > 0 && (
          <ul className="mt-3 space-y-1 text-xs leading-relaxed text-muted">
            {sim.notes.map((n) => (
              <li key={n} className="flex gap-1.5">
                <Info aria-hidden className="mt-0.5 size-3 shrink-0 text-faint" />
                {n}
              </li>
            ))}
          </ul>
        )}
      </div>

      {sim.logsExcerpt.length > 0 && (
        <details className="group rounded-xl bg-white/[0.02] ring-1 ring-inset ring-line">
          <summary className="cursor-pointer select-none px-4 py-2.5 text-xs text-muted hover:text-fg">
            Program logs ({sim.logsExcerpt.length} lines)
          </summary>
          <pre className="num max-h-64 overflow-auto px-4 pb-3 text-[11px] leading-relaxed text-faint">{sim.logsExcerpt.join("\n")}</pre>
        </details>
      )}

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
        <Button size="sm" onClick={onRerun}>
          <RefreshCw aria-hidden className="size-3.5" /> Re-simulate with a fresh quote
        </Button>
        {canReview && (
          <Button size="sm" variant="secondary" onClick={onReview} disabled={review.kind === "waiting"}>
            {review.kind === "waiting" ? <Spinner className="size-3.5" label="Waiting for wallet" /> : <WalletIcon aria-hidden className="size-3.5" />}
            Review in wallet
          </Button>
        )}
        <span className="text-xs text-faint">Simulated {new Date(data.simulatedAt).toLocaleTimeString()}</span>
      </div>
      {canReview && review.kind === "idle" && (
        <p className="text-xs leading-relaxed text-faint">
          Optional: your wallet shows its own preview of this exact transaction. If you approve, it only signs; we throw the signature away and
          never send it.
        </p>
      )}
      <div aria-live="polite">
        {review.kind === "approved" && (
          <p className="flex items-start gap-2 rounded-lg bg-white/[0.03] px-3 py-2 text-xs leading-relaxed text-muted ring-1 ring-inset ring-line">
            <ShieldCheck aria-hidden className="mt-0.5 size-3.5 shrink-0 text-emerald-300" />
            You approved in the wallet. We discarded the signature immediately; nothing was sent and no funds moved.
          </p>
        )}
        {review.kind === "rejected" && <p className="text-xs text-muted">{review.message}</p>}
      </div>
    </div>
  );
}
