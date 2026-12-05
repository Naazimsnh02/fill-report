# Fill Report methodology

Fill Report answers one question for a Solana wallet: **what did these swaps really cost, beyond the price shown?**
This document describes exactly how every number is produced, what each one depends on, and where the method stops being reliable.
The code that implements it lives in `src/lib/core/` (pure, unit-tested) and `src/lib/server/analyze.ts` (data fetching).

## 1. What is measured

For every swap the wallet signed in the window, Fill Report splits the hidden cost into parts that come from **independent evidence**:

| Component | What it is | Evidence | Exact or estimated |
|---|---|---|---|
| **Price impact + LP fee** | How much worse the fill was than the pool's price just before it | Other traders' fills in the same pool in earlier slots (CoinGecko pool trades) | Estimated, with a ± band |
| **Sandwich extraction** | Value taken by an attacker who traded just before and after you | The attacker's two trades (CoinGecko pool trades) plus each transaction's position in its block (Solana RPC) | Lower bound |
| **Priority fee** | What you paid validators to be scheduled sooner | `meta.fee` and the transaction's compute-budget settings (Solana RPC) | Exact |
| **Tips** | SOL sent to Jito and other landing services | System transfers to a registry of known tip accounts (Solana RPC) | Exact (for registered accounts) |
| **Base fee** | 5,000 lamports per signature | Solana RPC | Exact |

The headline is the sum of these parts. **Rows whose price evidence is too weak are labelled and left out of the price total instead of being guessed.** Exact fees are always counted.

## 2. From trades to swaps

CoinGecko's wallet-trades endpoint returns one record per AMM hop. A routed swap such as PUMP → SOL → USDC arrives as several records that share a transaction hash. We:

1. Group records by transaction and order hops by instruction index.
2. Compute the wallet's net flow per token: `net = Σ received − Σ spent`. Intermediate tokens net to about zero and are dropped (relative tolerance 1e-6).
3. Classify the swap as *simple* (one hop), *split* (several pools, same pair), *multi* (a route through intermediate tokens), or *cyclic* (the net input equals the net output, which looks like arbitrage).
4. Request trades CoinGecko flags as anomalous too (`include_anomalous=true`). They are shown and labelled, never silently dropped.

## 3. The reference price (benchmark)

For every hop **A → B** in pool **P** at slot **S**, the benchmark is **the pool's own price just before the trade**. We read it from other people's trades in that pool:

- Only trades in **slots strictly before S** are eligible. If a sandwich front-run was detected, only trades before the front-run are eligible. This keeps the user's own fill and any same-block manipulation out of the reference.
- The user's own transactions, attacker transactions and anomalous trades are excluded.
- We take trades within 20 slots of the newest eligible trade, and use the last ≤ 3 on each side:
  - *same side*: someone else also sold A for B;
  - *opposite side*: someone bought A with B.
- **Two-sided mid** (preferred): the geometric mean of the median same-side rate and the median opposite-side rate. Buys and sells sit on either side of the true price because each pays the LP fee. Taking the mid cancels this "fee bounce".
- **One-sided** (fallback): the median rate of whichever side traded. Its band is at least ± 50 bps because the pool fee may or may not be inside it.

All rates are pool-native (B per A). **No USD price goes into the benchmark.** USD is used only to display the cost, through CoinGecko's own USD price for the input token on that trade. An error in that conversion scales the dollar figure; it cannot create a cost that isn't there.

**Cost of a hop**

```
realised  = amountOut / amountIn
costBps   = (1 − realised / reference) × 10,000           positive = worse than the pre-trade price
costIn    = amountIn − amountOut / reference               in units of the input token
costUsd   = costIn × CoinGecko USD price of the input token
```

A swap's price cost is the sum of its hops' costs. Its bps figure is that sum divided by the swap's USD notional. A negative cost (price improvement) is kept: totals are net, not just losses.

**Band (±)** comes from the reference's own uncertainty: the larger of the half-spread between the two sides and the dispersion of the trades used. The headline band is the sum of per-swap bands, a conservative bound.

### Cross-check against an independent pool

For the hop's non-stable token, we find the deepest *other* pool quoted in SOL/USDC/USDT that passes these sanity checks:

- reserve ≥ $50k and 24h volume / reserve ≥ 0.02. This guards against spoofed liquidity: some pools report $1B+ reserves with almost no volume.
- at the time of the fill: a complete 15-second candle that closed ≤ 120 s before the fill, and ≥ $5k volume or ≥ 3 active candles in the previous 5 minutes.

We compare that candle's close with the USD price implied by our reference. If they disagree by more than max(100 bps, 2 × band), the row drops to medium confidence and the disagreement is shown.

## 4. Confidence, and what is excluded

| Grade | Rule | In totals? |
|---|---|---|
| **High** | Two-sided mid; newest reference trade ≤ 5 slots old (SOL/USDC/USDT pairs) or ≤ 20 slots (long-tail); ≥ 3 trades in the pool in the prior minute; band ≤ 150 bps; the independent pool agrees (or none exists) | Yes |
| **Medium** | A usable reference ≤ 60 s old that misses one of the high-confidence conditions (each reason is listed on the row) | Yes |
| **Excluded** | No eligible trade in the 60 s before the fill; pool trades unavailable; or CoinGecko flagged the trade as anomalous | **No.** The row stays visible with its reason |

There is deliberately **no outlier cut on the size of the cost**. A 25% loss against a 2-slot-old reference is real and should lead the report. Rows are excluded only for poor evidence.

## 5. Sandwich detection

For each hop A → B in pool P at slot S, we look at P's trades within ± 4 slots:

- **Front-run:** someone else trades A → B in slots [S − 4, S].
- **Back-run:** someone trades B → A in slots [S, S + 4] and unwinds 50–102% of the B the front-run bought. 98% or more is a full unwind; less is flagged *partial* (multi-victim or partial exit).
- **Profit:** the attacker's gross profit in A, `back.outA − front.inA × (back.inB / front.outB)`, must be positive.
- **Linkage:** the front and back are signed by the same address, or (because attackers rotate signers) both invoke the same top-level program that isn't a known router or DEX.
- **Ordering** is proven with each transaction's position in its block (`transactionIndex` from `getTransaction`):
  - **Confirmed:** all three in the same slot, front ≤ 5 positions before you, back ≤ 5 after.
  - **Probable:** strictly ordered front < you < back across slots inside the window.
  - **Unverified:** the order can't be proven. Shown as a lead, never counted.

**Loss estimate.** The attacker's gross profit (before their fees and tips) is a **lower bound** on what you lost. If other same-direction trades sat inside the sandwich, the profit is split pro rata by volume, and you are attributed only your share. Sandwich extraction is part of the price cost, so it is subtracted from the impact to avoid double counting. It is counted even when the benchmark is excluded, because it is measured from the attacker's own trades.

## 6. Fees, tips and lamport reconciliation

From `getTransaction` (`jsonParsed`, `maxSupportedTransactionVersion: 1`; live mainnet traffic already includes transaction v1):

- base fee = 5,000 lamports × signatures; priority fee = `meta.fee − base fee`. This is cross-checked against the compute-budget instructions (legacy/v0) or `transactionConfig.priorityFee` (v1).
- Base and priority fees count only when the analysed wallet paid the fee.
- Tips are system transfers from the wallet (top-level and inner instructions) to a registry of known tip accounts. Each registry entry links to its source. SOL sent to unknown accounts is not called a tip.
- **Reconciliation.** The wallet's observed SOL change (native + wSOL) is compared with the change the swap and fees explain:

  `swap SOL flow − fee − tips + rent refunds − rent deposits − other transfers`

  A transaction whose residual is under 10,000 lamports is marked *reconciled*.
- **Jupiter quote check.** When a swap went through Jupiter v6, we decode the route instruction's quoted output and slippage setting. We accept the decode only if its input amount matches the amount the wallet actually spent. Then we show quoted against received.

## 7. Recommendations

Three rules, each linked to the rows it comes from:

1. **Slippage cap** = 1.5 × the 90th percentile of your clean (unsandwiched) fill costs on long-tail tokens, rounded up to 25 bps and clamped to 0.5–10%. We list the sandwiched fills that would have reverted under that cap at the observed fill sizes. Real attackers would adapt their size, so treat this as indicative.
2. **Sandwich exposure:** count, size range and evidence.
3. **Priority fees and tips** as a share of volume, when above 10 bps.

The **fix-it** action builds a real Jupiter swap with the recommended cap and runs it through `simulateTransaction` (`sigVerify: false`, `replaceRecentBlockhash: true`). Nothing is signed or sent.

## 8. Limits (read these)

- **Data coverage.** Wallet trades come from CoinGecko's onchain index. A swap CoinGecko didn't index is missing. Solana DEX OHLCV history on CoinGecko starts around 30 Apr 2026. Wallet trades are limited to 30-day windows, and we analyse the most recent 150 swaps.
- **Intra-slot order.** CoinGecko trades carry the slot but not the position within it, so we never use same-slot trades as a reference. Ordering for sandwiches comes from Solana RPC.
- **Thin pools.** For tokens that trade rarely, the pre-trade price can be stale or one-sided; those rows are medium or excluded.
- **The pool list is today's snapshot.** The independent cross-check pool is chosen from CoinGecko's current top pools. We guard against this with the at-the-time liquidity check on the candle itself.
- **LP fee isn't separated** from price impact. Both are part of the cost of trading in that pool.
- **Sandwich detection is a heuristic.** It catches classic and wide sandwiches with matching amounts. It can miss attacks that split across many transactions or wallets with unlinked programs. The evidence for every detection is shown so it can be checked.
- **Terminal and platform fees** (e.g. trading bots that skim a percentage) are only attributed to accounts in the registry. Other SOL leaving the wallet shows up as a reconciliation residual or "other transfers", not as a guessed fee.
- **Token-2022 transfer-fee tokens** can make received amounts differ from pool output. These rows may show cost that is really a token tax.
- Market data: **Data by CoinGecko API**.
