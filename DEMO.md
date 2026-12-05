# Fill Report: 3-minute demo script

**Target:** under 3:00 with room to click. The narration is 321 words, about 2:18 at a calm 140 wpm (counts at the end).
Every figure comes from the saved report for `CH65bUWW…B2H5UL` (latest 150 swaps, generated 5 Dec 2026), so the numbers on screen match the script.

## Before recording

1. **Tab 1:** https://fill-report.vercel.app, the landing page, in a 1440 px window at 100% zoom with bookmarks hidden.
2. **Tab 2:** the sample share card from the README ("Example share card").
3. **Tab 3:** https://fill-report.vercel.app/methodology, scrolled to the top so the calibration chart is visible.
4. Run "Fix it" once on the sample report beforehand, so Jupiter and RPC responses are warm.

---

## 0:00–0:20 · The number

**Screen:**
1. On the landing page, click the sample wallet **"Sandwiched trader"**.
2. Let the headline sit for a beat.

**Say:**
> "If you trade memecoins on Solana, the price you're quoted isn't what you pay. Here's a real wallet: its latest 150 swaps, about two weeks of trading. Fill Report prices every fill against the pool's own price just before it. The hidden cost: **$558**, give or take $108."

## 0:20–0:50 · Where it went

**Screen:**
1. Point at the breakdown legend.
2. Point at **Price evidence 117 / 150** and click **why?** to show the excluded rows.

**Say:**
> "$379 is price impact and fees inside the swap. Then **$162 in terminal fees**: 123 payments, every one to the same fee wallet, found by reconciling each transaction's SOL. And every row is graded. 33 swaps had no reliable pre-trade price, so they're shown with the reason and **left out of the total**. We don't guess."

## 0:50–1:40 · One sandwich, proven

**Screen:**
1. In **Worst fills**, click row 3, **SOL → Zhaki · Sandwiched**.
2. Scroll the drawer to **Price around the fill**, then to **Sandwich evidence**.
3. Click one **Solscan tx** link, show it for two seconds, then come back.

**Say:**
> "One fill: $253 of SOL into a memecoin. The reference is other traders' trades in this pool, from earlier slots only, each linked to Solscan. On CoinGecko's 15-second candles, the dashed line is the pre-trade price; this fill landed **14% worse**, far outside the reference's ±2.4% band.
>
> "Why? Same slot, positions **228, 229, 230**. One address bought just before this trade and sold right after. Block positions come from Solana RPC, because CoinGecko gives the slot, not the order. The attacker made **$17.12**, and that lower bound is attributed to this fill."

## 1:40–2:20 · Fix it

**Screen:**
1. Close the drawer and point at **Cap slippage at 0.50%**.
2. Click **Build & simulate**.
3. Show **Simulation succeeded** and the "Simulated, nothing was signed or sent" banner.

**Say:**
> "On their Jupiter fills, 90% landed within 0.01% of the quote, so a half-percent cap costs almost nothing. At that cap this sandwich would likely have reverted. One tap builds the real Jupiter swap for the same pair, sized to what the wallet holds today, and runs it through `simulateTransaction` on mainnet. Nothing is signed or sent, and no funds are needed."

## 2:20–2:50 · Share and methodology

**Screen:**
1. Point at **Connect this wallet and sign in to share** in the report header.
2. Switch to tab 2 (share card), then to tab 3 (methodology).

**Say:**
> "Owners sign in with Solana, which is free message signing, to publish a share card the server recomputes, so it can't be faked. And the method is open. On deep pools the benchmark should recover the pool's fee: Orca's 4 basis points measures 5.2, and Raydium's 25 measures 25.3. Fill Report: what your swaps really cost, with the proof. Data by CoinGecko API."

---

## Backup plan

- **Live API slow or failing:** sample wallets load from saved reports, so the headline, breakdown and evidence tables still work. The drawer chart and "Fix it" are live calls; if one fails, the panel shows the error and you keep going.
- **Simulation error** (for example the wallet's SOL balance changed): say "the simulation runs against today's balance" and move on. The recommendation and its evidence still stand.
- **Avoid the probable sandwich** ($0.04, 20 co-victims). Stick to the confirmed one.

## Timing check

Word counts of the narration above, at 140 wpm. The gap to each slot's length is time for clicks and pauses:

| Section | Slot | Words | Spoken |
|---|---|---|---|
| The number | 0:00–0:20 | 48 | ~21 s |
| Where it went | 0:20–0:50 | 56 | ~24 s |
| One sandwich | 0:50–1:40 | 92 | ~39 s |
| Fix it | 1:40–2:20 | 62 | ~27 s |
| Share + methodology | 2:20–2:50 | 63 | ~27 s |
| **Total** | | **321** | **~2:18** |
