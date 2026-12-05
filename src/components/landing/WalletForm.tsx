"use client";

import { ArrowRight, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { isSolanaAddress } from "@/lib/core/address";
import { Button } from "@/components/ui/Button";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Spinner } from "@/components/ui/Spinner";
import { cn } from "@/components/ui/cn";
import { SampleWallets } from "./SampleWallets";
import { sampleHref } from "./sample-wallets";

export type WindowDays = "7" | "30";

const WINDOW_OPTIONS = [
  { value: "7" as const, label: "7 days" },
  { value: "30" as const, label: "30 days" },
];

/** Accepts a bare address or a pasted explorer URL (takes the last path segment). */
function extractAddress(input: string): string {
  const s = input.trim();
  if (!s.includes("/")) return s;
  const path = s.split(/[?#]/)[0].replace(/\/+$/, "");
  return path.slice(path.lastIndexOf("/") + 1);
}

export function WalletForm({ connectSlot, defaultDays = "7" }: { connectSlot?: ReactNode; defaultDays?: WindowDays }) {
  const router = useRouter();
  const inputId = useId();
  const errorId = useId();
  const [value, setValue] = useState("");
  const [days, setDays] = useState<WindowDays>(defaultDays);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const go = (address: string) => {
    startTransition(() => router.push(`/report/${address}?days=${days}`));
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const address = extractAddress(value);
    if (!address) return setError("Paste a Solana wallet address.");
    if (!isSolanaAddress(address)) return setError("That doesn’t look like a Solana address (base58, 32–44 characters).");
    setError(null);
    go(address);
  };

  return (
    <div className="space-y-6">
      <form onSubmit={onSubmit} noValidate className="panel p-2 shadow-2xl shadow-black/30">
        <label htmlFor={inputId} className="sr-only">
          Solana wallet address
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Wallet aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-faint" />
            <input
              id={inputId}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Paste a Solana wallet address"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              className={cn(
                "num h-12 w-full rounded-xl bg-white/[0.03] pl-10 pr-3 text-sm text-fg outline-none ring-1 ring-inset ring-line transition-shadow placeholder:font-sans placeholder:text-faint focus:ring-accent/60",
                error && "ring-rose-400/60",
              )}
            />
          </div>
          <Button type="submit" variant="primary" size="lg" disabled={pending} className="sm:w-auto">
            {pending ? <Spinner label="Opening report" /> : null}
            Get report
            {!pending && <ArrowRight aria-hidden className="size-4" />}
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-0.5 pt-2.5">
          <SegmentedControl label="Report window" options={WINDOW_OPTIONS} value={days} onChange={setDays} size="sm" />
          {connectSlot}
        </div>
        {error && (
          <p id={errorId} role="alert" className="px-1.5 pb-1 pt-2 text-xs text-rose-300">
            {error}
          </p>
        )}
      </form>
      <SampleWallets onPick={(w) => startTransition(() => router.push(sampleHref(w, days)))} />
    </div>
  );
}
