import type { ReactNode } from "react";
import { WalletForm } from "./WalletForm";

export function Hero({ connectSlot }: { connectSlot?: ReactNode }) {
  return (
    <section className="mx-auto w-full max-w-5xl px-5 pb-16 pt-16 sm:pt-24">
      <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent">Execution audit for Solana swaps</p>
      <h1 className="mt-4 text-balance text-4xl font-semibold leading-[1.05] tracking-tight sm:text-6xl">
        What did your swaps <span className="text-muted">really</span> cost?
      </h1>
      <p className="mt-5 max-w-2xl text-pretty text-base leading-relaxed text-muted">
        Each fill is priced against the pool’s pre-trade price, then split into price impact, sandwich extraction,
        terminal fees, priority fees and tips. Every number links to the on-chain evidence behind it.
      </p>
      <div className="mt-9">
        <WalletForm connectSlot={connectSlot} />
      </div>
    </section>
  );
}
