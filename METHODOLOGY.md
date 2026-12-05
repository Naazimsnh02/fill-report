# Fill Report methodology

Fill Report answers one question for a Solana wallet: **what did these swaps really cost, beyond the price shown?**
This document describes how every number is produced, what each one depends on, and where the method stops being reliable.
The code lives in `src/lib/core/` (pure functions, unit-tested) and `src/lib/server/analyze.ts` (data fetching). Every parameter named below is a constant in that code.

## 1. What is measured

For every swap the wallet signed in the window, Fill Report splits the hidden cost into parts that come from **independent evidence**:

| Component | What it is | Evidence | Exact or estimated |
|---|---|---|---|
| **Price impact & in-swap fees** | How much worse the fill was than the pool's price just before it | Other traders' fills in the same pool in earlier slots (CoinGecko pool trades) | Estimated, with a ± band |
| **Sandwich extraction** | Value taken by an attacker who traded just before and after you | The attacker's two trades (CoinGecko) plus each transaction's position in its block (Solana RPC) | Lower bound, given the detection |
| **Priority fee** | What you paid to be scheduled sooner | `meta.fee` and the transaction's compute-budget settings (Solana RPC) | Exact |
| **Tips** | SOL sent to Jito and other landing services | Transfers to a registry of known tip accounts (Solana RPC) | Exact for registered accounts |
| **Base fee** | 5,000 lamports per signature | Solana RPC | Exact |
| **Terminal & protocol fees** | Fees charged on top of the swap (trading terminals, protocol and creator fees) | SOL transfers to unregistered accounts, plus a bounded reconciliation residual (Solana RPC) | Transfers exact; residual inferred |

The headline is the sum of these parts. **Rows whose price evidence is too weak are labelled and left out of the price total instead of being guessed.** Next to the total we show the share of your volume the price cost was measured on; excluded rows are not zero-cost, they are unmeasured.

## 2. From trades to swaps

CoinGecko's wallet-trades endpoint returns one record per AMM hop. A routed swap such as PUMP → SOL → USDC arrives as several records that share a transaction hash. We:

1. Group records by transaction and order hops by the instruction index in the trade id.
2. Compute the wallet's net flow per token: `net = Σ received − Σ spent`. Intermediate tokens net to about zero and are dropped. The tolerance is 1e-6 of the token's gross flow. If that leaves more than one input or output, a second pass allows up to 1%, because routes often leave a small remainder of the intermediate token (fees taken on top, rounding).
3. Classify the swap as *simple* (one hop), *split* (several pools, same pair), *multi* (a route through intermediate tokens), or *cyclic* (the net input equals the net output, which looks like arbitrage). **Cyclic swaps are excluded from totals.** CoinGecko often indexes only part of such a route, so its cost would be wrong.
4. Request trades CoinGecko flags as anomalous too (`include_anomalous=true`). They are shown and labelled, never silently dropped, and never used as a reference.

## 3. The reference price (benchmark)

For every hop **A → B** in pool **P** at slot **S**, the benchmark is **the pool's own price just before the trade**, read from other people's trades in that pool.

**Slot length.** Mainnet slots are currently about **0.213 s**. We measured this with `getBlockTime` over 1,000-slot spans on 6 Dec 2026; slots are no longer the classic 400 ms. Every time window below is defined in seconds and converted to slots with that figure.

**Eligible trades**
- Only trades in **slots strictly before S** count. If a counted sandwich was detected, only trades before its front-run count. This keeps the user's own fill and same-block manipulation out of the reference.
- The user's own transactions, the attacker's transactions and anomalous trades are excluded.
- We keep trades within about 8 s (38 slots) of the newest eligible trade.
- **Stray prints are dropped**, per side: anything further than max(100 bps, 5 × MAD) from that side's median.
- We then use the last ≤ 3 trades on each side:
  - *same side*: someone else also sold A for B;
  - *opposite side*: someone bought A with B.

**Two kinds of reference**
- **Two-sided mid** (preferred): the geometric mean of the median same-side rate and the median opposite-side rate. Buys and sells sit on either side of the true price because each pays the pool fee, and the mid cancels this "fee bounce".
- **One-sided** (fallback): the median rate of whichever side traded. Its band has a floor because the pool fee may or may not be inside it: ± 50 bps for SOL/USDC/USDT pairs and ± 150 bps for long-tail tokens, whose pools charge 0.25–1.25%.

All rates are pool-native (B per A). **No USD price goes into the benchmark.** USD is used only to display the cost, through CoinGecko's own USD price for the input token on that trade. An error in that conversion scales the dollar figure; it cannot create a cost that isn't there.

**Cost of a hop**

```
realised  = amountOut / amountIn
costBps   = (1 − realised / reference) × 10,000           positive = worse than the pre-trade price
costIn    = amountIn − amountOut / reference               in units of the input token
costUsd   = costIn × CoinGecko USD price of the input token
```

A swap's price cost is the sum of its hops' costs, and its bps figure is that sum divided by the swap's USD notional. A negative cost (price improvement) is kept, so totals are net, not just losses.

**What the cost contains**
- Price impact.
- Pool fees taken *inside* the swap amounts.
- Any sandwich loss.
- Other traders' flow in your slot ahead of you, which we cannot exclude because CoinGecko gives no in-slot order.
- Drift since the reference.

Fees charged *on top* of the swap amounts (for example PumpSwap and pump.fun fees on buys) appear under "Terminal & protocol fees" instead. **The sum is exact; the split between the two lines depends on the venue and direction.**

**Band (±): the reference's own uncertainty**
- **Base term:**
  - two-sided: the larger of the half-spread between the sides and each side's dispersion;
  - one-sided: the larger of the floor and the dispersion.
- **Staleness term:** `2σ × √(age − 4 slots)`, added in quadrature.
  - σ is the pool's own robust volatility per √slot, `1.4826 × median |Δln rate| / √Δslots`, estimated from consecutive same-side trades in the prior minute.
  - With fewer than 3 such changes, we assume a conservative default σ: about 1 bp/√s for SOL/stablecoin pairs and about 65 bp/√s for long-tail tokens. A thin pool with a stale print is exactly where the price may have moved most.
  - References under ~0.8 s old get no staleness term; their noise is already in the dispersion.
- **Headline band:** two-sided rows combine in quadrature (independent errors). One-sided rows add linearly, because a possible fee bias points the same way on each.

### Validation

- **Calibration** (shown on the methodology page): for small trades in deep pools, impact is ≈ 0, so the measured cost should equal the pool's LP fee.
  - Orca SOL/USDC (fee 4 bps, read on-chain): median measured cost **5.16 bps** over 1,980 trades.
  - Raydium AMM v4 SOL/USDC (fee 25 bps): **25.27 bps** over 788 trades.
- **Quote check:** on Jupiter swaps, cost against our reference and shortfall against Jupiter's quote are measured independently. Where the quote priced no impact they agree: major pairs differ by about the pool fee.

### Sanity check against an independent pool

For the hop's non-stable token, we find the deepest *other* pool quoted in SOL/USDC/USDT that passes these checks:
- reserve ≥ $50k and 24h volume / reserve ≥ 0.02 (guards against spoofed liquidity: some pools report $1B+ reserves with almost no volume);
- at the time of the fill, a complete 15-second candle that closed ≤ 30 s before it, with ≥ $5k volume or ≥ 3 active candles in the previous 5 minutes.

We compare that candle's close with the USD price implied by our reference. If they differ by more than max(100 bps, 2 × band), the row drops to medium confidence and the difference is shown. This is a **tripwire for gross errors** (wrong pool, bad prints), not a second benchmark. It is not required for high confidence, and long-tail tokens rarely have an independent pool.

## 4. Confidence, and what is excluded

| Grade | Rule | In totals? |
|---|---|---|
| **High** | Two-sided mid; newest reference trade ≤ ~2 s old (SOL/USDC/USDT pairs) or ≤ ~8 s (long tail); ≥ 3 trades in the pool in the prior minute; band ≤ 150 bps; the sanity check passes or there is none | Yes |
| **Medium** | A usable reference that misses one of the high-confidence conditions (each reason is listed on the row) | Yes |
| **Excluded** | Any of these: no eligible trade in the 60 s before the fill; band > ± 500 bps; a one-sided reference with fewer than 3 trades in the prior minute; pool trades unavailable; the trade is flagged anomalous; a cyclic route; no USD size | **No.** The row stays visible with its reason |

There is deliberately **no outlier cut on the size of the cost**. A 7% loss against a fresh two-sided reference is real and should lead the report. Rows are excluded only for poor evidence.

## 5. Sandwich detection

For each hop A → B in pool P at slot S, we look at P's trades within ± W slots (W ≈ 1.6 s = 8 slots):

- **Front-run:** someone else trades A → B in slots [S − W, S].
- **Back-run:** someone trades B → A in slots [S, S + W] and unwinds 50–102% of the B the front-run bought. 98% or more is a full unwind; less is flagged *partial*.
- **Profit:** the attacker's gross profit in A, `back.outA − front.inA × (back.inB / front.outB)`, must be positive.
- **Linkage:**
  - *Same signer*: the front and back are signed by the same address.
  - *Same program*: both invoke the same top-level program that isn't a known router or DEX. Attackers rotate signers, but two unrelated users of the same trading terminal also share a program, so a same-program link must look like an atomic bot round trip:
    - unwind 98–100.5%;
    - a front-run of at least 25% of your input;
    - the program does not appear in your own transaction.
- **Ordering** is proven with each transaction's position in its block (`transactionIndex` from `getTransaction`):
  - **Confirmed:** all three in the same slot, front ≤ 5 positions before you, back ≤ 5 after. Counted.
  - **Probable:** strictly ordered front < you < back across slots inside the window. Counted only when the link is the same signer. A same-program probable is shown as a lead.
  - **Unverified:** the order can't be proven. Shown as a lead, never counted.
- **Consistency:** a sandwich can't have taken more than your fill lost against the pre-trade price plus its band. If the claimed extraction exceeds that, the detection is shown as a lead and not counted.

**Loss estimate.** The attacker's gross profit (before their fees and tips) is a **lower bound** on what you lost, given that the detection is right. If other same-direction trades sat inside the sandwich, the profit is split pro rata by volume and you are attributed only your share; this dilution is conservative. Sandwich extraction is part of the price cost, so it is subtracted from impact to avoid double counting. It is counted even when the benchmark is excluded, because it is measured from the attacker's own trades.

## 6. Fees, tips and lamport reconciliation

From `getTransaction` (`jsonParsed`, `maxSupportedTransactionVersion: 1`; live mainnet traffic already includes transaction v1, SIMD-0385):

- **Fees**
  - base fee = 5,000 lamports × (signatures + precompile signatures); priority fee = `meta.fee − base fee`.
  - The priority fee is cross-checked against the compute-budget instructions (legacy/v0) or the transaction config (v1).
  - Base and priority fees count only when the analysed wallet paid the fee.
- **Tips** are system transfers from the wallet (top-level and inner instructions) to a registry of known tip accounts: Jito, Helius Sender, Nozomi, bloXroute and Astralane. Each registry entry links to its public source; last verified 5 Dec 2026. SOL sent to unknown accounts is never called a tip.
- **Reconciliation.** The wallet's observed SOL change (native + wSOL) is compared with the change the swap and fees explain:

  `swap SOL flow − fee − tips + rent refunds − rent deposits − other transfers`

  - *Reconciled*: the residual is under 10,000 lamports.
  - *Attributed*: fee-sized SOL left the wallet outside the swap, through unregistered transfers or a residual. It is counted as "Terminal & protocol fees" and capped at 3% of the swap's notional; anything larger is reported as an unexplained residual and not counted.
  - Cyclic swaps and swaps with anomalous legs are not reconciled, because the swap side of the equation isn't reliable.
- **Jupiter quote check.** When a swap went through Jupiter v6, we decode the route instruction's quoted output and slippage setting. We accept the decode only if its input amount matches what the wallet actually spent, then show quoted against received.

## 7. Recommendations

Each rule links to the rows it comes from.

1. **Slippage cap**, per scope (SOL/stablecoin pairs and long-tail tokens):
   - **Sizing:** 1.5 × the 90th percentile of the **shortfall against Jupiter's quote** on non-sandwiched fills, rounded up to 25 bps and clamped to 0.5–10%. It needs ≥ 10 decoded quotes in the scope. Slippage is enforced against the quote, and the quote already includes impact, so cost against the pre-trade price would overstate the cap.
   - **Censoring:** fills that broke your setting reverted and are not in the sample, so the cap is a floor to test, not a guarantee.
   - **Fallback:** without enough quotes, we size from cost against the pre-trade price and label it as an upper bound.
   - **Reverted fills:** we list the counted sandwiches that would have reverted. A fill counts if it landed further below its quote than the cap, or, with no quote, if extraction ÷ size exceeds the cap. Real attackers adapt their size, so treat this as indicative.
2. **Impact, not slippage:** fills that landed on Jupiter's quote but still cost ≥ 3% against the pre-trade price. The pool was too thin for the size, and no slippage setting fixes that.
3. **Sandwich exposure:** count, size range and evidence.
4. **Priority fees and tips** as a share of volume, when above 10 bps.

The **fix-it** action builds a real Jupiter swap with the recommended cap and runs it through `simulateTransaction` (`sigVerify: false`, `replaceRecentBlockhash: true`). Nothing is signed or sent.

## 8. Limits (read these)

- **Data coverage.** Wallet trades come from CoinGecko's onchain index, so a swap CoinGecko didn't index is missing. Wallet trades are limited to 30-day windows, and we analyse the most recent 150 swaps.
- **In-slot order.** CoinGecko trades carry the slot but not the position within it, so we never use same-slot trades as a reference. The cost therefore includes other traders' same-slot flow ahead of you. Ordering for sandwiches comes from Solana RPC.
- **Thin pools.** For tokens that trade rarely, the pre-trade price can be stale or one-sided. The band widens with staleness, and rows beyond ± 500 bps are excluded.
- **Momentum.** The median of recent prints lags in a trending pool, which slightly overstates cost for buyers chasing a move and understates it for sellers.
- **Fee split.** Fees inside the swap amounts are part of "price impact & in-swap fees"; fees on top are "terminal & protocol fees". The total is exact, but the split varies by venue.
- **Sandwich detection is a heuristic.** It catches classic sandwiches with matching amounts and provable order. It can miss attacks split across many transactions or wallets with unlinked programs. The evidence for every detection is shown so it can be checked.
- **Other fees** in the residual are inferred. Transfers to specific accounts are exact and listed per row.
- **The pool list is today's snapshot.** The independent pool for the sanity check is chosen from CoinGecko's current top pools. The at-the-time liquidity check on the candle guards against this.
- **Token-2022 transfer-fee tokens** can make received amounts differ from pool output. These rows may show cost that is really a token tax.
- **Saved reports.** Sample wallets open a saved report so the demo never depends on live API quotas. Each says when it was generated and links to a live run.
- Market data: **Data by CoinGecko API**.
