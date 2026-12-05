const STEPS = [
  {
    title: "Find your fills",
    body: "We pull the wallet’s recent DEX trades from CoinGecko’s on-chain data and group hops that share a transaction into swaps.",
  },
  {
    title: "Price them before they happened",
    body: "For every hop we read other traders’ fills in the same pool in strictly earlier slots, then sanity-check it against an independent pool’s 15-second candle.",
  },
  {
    title: "Account for every lamport",
    body: "Fees, priority fees and tips come from the transaction itself, reconciled against your SOL balance change. Sandwiches are matched from the block order.",
  },
];

export function HowItWorks() {
  return (
    <section id="how-it-works" aria-labelledby="how-heading" className="mx-auto w-full max-w-5xl px-5 py-16">
      <h2 id="how-heading" className="text-sm font-semibold tracking-tight">
        How it works
      </h2>
      <ol className="mt-6 grid gap-4 md:grid-cols-3">
        {STEPS.map((s, i) => (
          <li key={s.title} className="panel p-5">
            <span className="num text-xs text-accent">0{i + 1}</span>
            <h3 className="mt-3 text-[15px] font-medium tracking-tight">{s.title}</h3>
            <p className="mt-2 text-[13px] leading-relaxed text-muted">{s.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
