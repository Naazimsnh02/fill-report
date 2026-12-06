# Fill Report

**What did your Solana swaps really cost?** Paste any wallet and Fill Report measures every fill against the pool's own pre-trade price. It then splits the hidden cost into price impact, sandwich extraction, priority fees, tips and terminal fees, with the evidence behind each number one click away.

Built for the CoinGecko × Solana "Long Tail" hackathon, Trading & Financial Markets track. **All code is new work from 1 Dec 2026.**

- **Live app:** https://fill-report.vercel.app
- **Example share card:** [a sample wallet's card](https://fill-report.vercel.app/s/eyJ2IjoxLCJ3YWxsZXQiOiJDSDY1YlVXVzFTanVZQzFZRVFVcEM2a0x0Uk1wVHE0aHR4UjJnZ0IySDVVTCIsImZyb21TZWMiOjE3OTM5MDYxNzIsInRvU2VjIjoxNzk2NDk4MTcyLCJkYXlzIjozMCwidG90YWxVc2QiOjU1OC40OTE4NTc0MTUxMzcsImJhbmRVc2QiOjEwOC4wNTk5MjQyMjg0ODkzNiwiaW1wYWN0VXNkIjozNzguNjYyODA3MDcxNjY3MSwic2FuZHdpY2hVc2QiOjE3LjE1NzA3MDM4ODkwOTM1NCwiZmVlc1VzZCI6MC4wNzgwOTY4ODk1MzM3ODYzNSwidGlwc1VzZCI6MC40MDk5MDM1MTcyNDQ3MDkxLCJ0ZXJtaW5hbFVzZCI6MTYyLjE4Mzk3OTU0Nzc4MjEyLCJzd2Fwc0FuYWx5c2VkIjoxNTAsInN3YXBzSW5jbHVkZWQiOjExNywidm9sdW1lVXNkIjoyMDI3My4wMDY4MjU3ODIwMzUsImNvc3RCcHNPZlZvbHVtZSI6MTk1LjI0LCJzYW5kd2ljaGVzIjoyLCJ2ZXJpZmllZE93bmVyIjpmYWxzZSwiY3JlYXRlZEF0IjoxNzk2NDk4MjQ2NDk2LCJleHAiOjE4MDQyNzQyNDY0OTZ9.qzYhAOHCdZK76r4qy3Qt_8-L1K8bI9ZYgy9mH-qoHOk)
- **Demo video (3 min):** https://youtu.be/SsIf7zKcC6c
- **Methodology:** [METHODOLOGY.md](METHODOLOGY.md), also rendered in the app at `/methodology`

![Report overview](readme-assets/report.jpg)

## Why it exists

A trader sees the quoted price, not the fill. On Solana the gap is made of several things:
- price impact in thin pools;
- sandwich bots that trade around you;
- priority fees and tips you were nudged to pay;
- terminal fees charged on top of the swap.

Each is invisible on its own. Fill Report adds them up per wallet and shows **how each figure was derived**. Every figure links to the trades or transaction behind it, and rows whose evidence is weak are labelled and **left out of totals rather than guessed**.

## What you can do

| | |
|---|---|
| **Paste any wallet** or pick a sample | No wallet or funds needed. Sample wallets open a saved report (with a "Run it live" link), so the headline, breakdown and evidence tables load without live API calls. The drawer's candle chart and "Fix it" are always live |
| **Read the headline** | Total hidden cost with a ± band, the share of your volume it was measured on, and a breakdown bar |
| **Open any fill** | Evidence drawer: the reference trades with Solscan links, the reference rate and age, cost in bps, USD and tokens, the independent pool's 15 s candles, fees, tips, lamport reconciliation and the Jupiter quote check |
| **See a sandwich** | Front-run, your fill and back-run with their slots and positions in the block, the attacker's profit and your share |
| **Fix it** | A real Jupiter swap with the recommended slippage cap, run through `simulateTransaction` against mainnet. **Labelled as a simulation; nothing is signed or sent** |
| **Share** | Sign in with Solana (free message signing) to publish a signed share card with an OG image |

![Sandwich evidence](readme-assets/sandwich.jpg)

## Run it locally

You need Node.js ≥ 20 and pnpm (`corepack enable` installs the pinned version), plus keys:
- **CoinGecko, paid plan.** The onchain wallet-trades endpoint isn't available on the free Demo plan.
- **Helius**, the free tier is enough.
- **Jupiter** (optional), only for "Fix it".

No keys? The sample wallets still open their saved reports; live analysis needs the keys.

```bash
git clone https://github.com/Naazimsnh02/fill-report.git && cd fill-report
corepack enable
pnpm install
cp .env.example .env        # then fill in the keys (see below)
pnpm dev                    # http://localhost:3000
```

| Variable | Needed for | Where to get it |
|---|---|---|
| `COINGECKO_PRO_API_KEY` | Everything: trades, pool trades, candles, pools, token metadata | CoinGecko API dashboard |
| `COINGECKO_API_BASE_URL` | Defaults to `https://pro-api.coingecko.com/api/v3` | |
| `HELIUS_API_KEY` | Fees, tips, block position, reconciliation, simulation | helius.dev |
| `JUPITER_API_KEY` | The simulated "fix it" swap only | portal.jup.ag |
| `SESSION_SECRET` | Signing SIWS sessions and share links (32+ random chars). Optional locally; set it in production | `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` |

Other commands:

```bash
pnpm test        # 180+ unit tests: pricing, slippage, sandwich, fees, SIWS
pnpm lint
pnpm build && pnpm start
# Run a full report from the command line (prints a summary; --snapshot saves a sample-wallet report)
node --conditions=react-server --env-file=.env --import tsx scripts/run-report.ts <wallet> 30
```

**Keys never reach the browser.** Every CoinGecko, Helius and Jupiter call goes through server routes (`src/app/api/*`). The Helius key only works inside the RPC URL, so that URL is built and used only on the server (`src/lib/server/env.ts`). Errors report variable names, never values.

## How the CoinGecko API is used

CoinGecko onchain data is the backbone. The benchmark, the sandwich search and the USD conversion all come from it.

| Endpoint | Used for |
|---|---|
| `GET /onchain/networks/solana/wallets/{wallet}/trades` (`include_anomalous=true`, cursor paging, ≤ 30-day windows) | The wallet's swaps. Multi-hop routes arrive as legs sharing a transaction hash and are regrouped by instruction index |
| `GET /onchain/networks/solana/pools/{pool}/trades/range` (unix seconds, ≤ 300 per page) | **The reference price.** Other traders' fills in the same pool in slots strictly before yours. Also the sandwich search: front- and back-runs around your fill |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/second?aggregate=15&token=…&currency=usd` | The 15-second candle from an independent pool: a sanity check on the reference, and the chart in the evidence drawer |
| `GET /onchain/networks/solana/tokens/{token}/pools` | Choosing that independent pool, with spoofed-liquidity guards (reserve ≥ $50k, volume ÷ reserve ≥ 0.02) |
| `GET /onchain/networks/solana/tokens/multi/{addresses}` | Token symbols, logos and decimals |

- **Caching:** every response is cached in two tiers, an in-memory LRU plus Vercel Runtime Cache. Immutable history (closed trade ranges, closed candles) is cached for 7 days, pools for 1 hour and wallet trades for 10 minutes. Identical in-flight requests are de-duplicated and each upstream has its own rate limiter.
- **Benchmark:** CoinGecko's per-trade USD prices are used **only to display** costs in dollars; the benchmark itself is pool-native. Anomalous trades are shown and labelled but never used as a reference.
- **Attribution:** "Data by CoinGecko API" appears wherever data is shown.

## How Solana is used

| What | How |
|---|---|
| **Fees** | `getTransaction` (`jsonParsed`, `maxSupportedTransactionVersion: 1`, since live mainnet already carries transaction v1). Base fee = 5,000 × (signatures + precompile signatures); priority fee = `meta.fee` − base, cross-checked against compute-budget settings |
| **Tips** | Transfers to a sourced registry of Jito, Helius Sender, Nozomi, bloXroute and Astralane tip accounts |
| **Block position** | `transactionIndex` from `getTransaction` proves the order front-run < you < back-run. CoinGecko gives the slot but not the position within it |
| **Lamport reconciliation** | The wallet's observed SOL change is explained line by line (swap, fee, tips, rent, transfers); unexplained residuals are flagged |
| **Jupiter quote check** | The Jupiter v6 route instruction is decoded for the quoted output and slippage setting, accepted only if its input matches what the wallet actually spent |
| **Fix it** | Jupiter quote + swap transaction for the wallet's typical pair and size, then `simulateTransaction` (`sigVerify: false`, `replaceRecentBlockhash: true`) with before/after balances. No funds needed |
| **Wallets** | Phantom and any Wallet Standard wallet; Sign-In With Solana (`solana:signIn`, falling back to `signMessage`), verified server-side with ed25519 |

## Methodology in one screen

- **Reference:** the geometric mid of the median buy and sell rates from the last ≤ 3 trades per side in the same pool, in strictly earlier slots. Stray prints are dropped, and if no buy-and-sell pair is available we fall back to one side.
- **Band (±):** spread and dispersion, widened for staleness by the pool's own volatility (`2σ√age`, in quadrature). Bands over ± 500 bps are excluded.
- **Cost** = `1 − realised ÷ reference`. It includes price impact and fees taken inside the swap amounts. Fees charged on top appear under "Terminal & protocol fees", so the total is exact.
- **Confidence:** high, medium or excluded, with the reason shown on every row. Excluded rows stay visible.
- **Sandwiches:**
  - the back-run must unwind 50–102% of the front-run and the attacker must profit;
  - front and back must be linked by the same signer, or by the same bot program under strict conditions;
  - order is proven by position in the block: *confirmed* (same slot, ≤ 5 positions apart) or *probable*;
  - the loss is the attacker's profit × your share, a **lower bound**.
- **Validation:** for small trades in deep pools the benchmark should recover the pool's fee. Orca SOL/USDC (fee 4 bps) measures 5.16 bps over 1,980 trades; Raydium v4 (25 bps) measures 25.27 bps over 788.

**Limits:**
- coverage is whatever CoinGecko indexed (the latest 150 swaps, ≤ 30 days);
- trades in your own slot are never used as a reference, so their flow is inside your cost;
- thin pools get wide bands or are excluded;
- sandwich detection is a heuristic and shows its evidence.

The full list is in [METHODOLOGY.md](METHODOLOGY.md#8-limits-read-these).

![Methodology and calibration](readme-assets/methodology.jpg)

## Architecture

```
src/lib/core/        pure, tested domain logic: swaps, reference, sandwich, otherFees, report (rollup, summary, recommendations)
src/lib/coingecko/   typed CoinGecko client (zod-validated) with caching and rate limiting
src/lib/solana/      RPC client, transaction cost parser, tip registry, simulation
src/lib/server/      env, cache, rate limits, the analyse pipeline, share-card signing
src/app/api/         report/swaps, report/analyze (batched; the server re-derives each swap), evidence/candles, fix, share, siws/*
src/components/      report UI, evidence drawer, fix-it panel, wallet + SIWS
```

- **Pipeline:** the browser loads the wallet's swaps once, then asks the server to analyse them in small batches, so rows appear progressively and no serverless call runs long. The server re-derives every swap from CoinGecko itself, so a client can't submit doctored numbers. Failed batches retry with backoff and the report says what's missing.
- **Stack:** Next.js 16 App Router, React 19, Tailwind v4, big.js for exact decimal maths, zod, Vitest.

## What's new (hackathon scope)

Everything in this repository was built from 1 Dec 2026 for this hackathon; there is no earlier project.
