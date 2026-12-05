import { CoinGeckoAttribution } from "@/components/brand/CoinGeckoAttribution";
import { Logo } from "@/components/brand/Logo";
import { Hero } from "@/components/landing/Hero";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { WhatWeMeasure } from "@/components/landing/WhatWeMeasure";
import { ConnectButton } from "@/components/wallet/ConnectButton";

export default function Home() {
  return (
    <div className="relative flex flex-1 flex-col overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[520px] bg-[radial-gradient(60%_50%_at_50%_0%,rgb(139_147_255/0.10),transparent_70%)]"
      />
      <header className="relative mx-auto flex w-full max-w-5xl items-center justify-between px-5 py-5">
        <Logo />
        <nav className="flex items-center gap-4">
          <a href="#how-it-works" className="hidden rounded-md text-[13px] text-muted transition-colors hover:text-fg sm:inline">
            How it works
          </a>
          <a href="/methodology" className="hidden rounded-md text-[13px] text-muted transition-colors hover:text-fg sm:inline">
            Methodology
          </a>
          <ConnectButton />
        </nav>
      </header>
      <main className="relative flex-1">
        <Hero />
        <WhatWeMeasure />
        <HowItWorks />
      </main>
      <footer className="relative border-t border-line">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-2 px-5 py-6 text-[11px] text-faint sm:flex-row sm:items-center sm:justify-between">
          <p>Read-only analysis of public on-chain data. Not financial advice.</p>
          <CoinGeckoAttribution />
        </div>
      </footer>
    </div>
  );
}
