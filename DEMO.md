# Fill Report: 3-minute demo script

**Target:** under 3:00. The narration is 394 words, about 2:49 at a calm 140 wpm (counts below).
Every figure below comes from the saved report for `CH65bUWW…B2H5UL` (30 days, generated 5 Dec 2026), so the numbers on screen match the script exactly.

## Before recording

- Open the live app on the landing page in a 1440 px wide window. Hide bookmarks; zoom 100%.
- Second tab, already loaded: the sample share card link from the README.
- Phantom installed, with an empty wallet (no SOL needed). It's only used to show Sign-In With Solana.
- Run the "Fix it" simulation once beforehand. Jupiter and RPC responses are cached, so the take is fast.

---

## 0:00–0:20 · The number

**Screen:**
1. On the landing page, click the sample wallet **"Sandwiched trader"**.
2. The report opens; let the headline sit for a beat.

**Say:**
> "This is a real Solana wallet's last 150 swaps. Fill Report prices every fill against the pool's own price just before it, then adds up everything you paid beyond the quote. For this trader that's **$558** over 30 days, about **2% of their volume**, plus or minus $108 of reference uncertainty."

## 0:20–0:50 · Where it went

**Screen:**
1. Hover the breakdown bar.
2. Point at "Price cost measured on 81% of your volume" and click **why?** (excluded rows).

**Say:**
> "Most of it is price impact and fees taken inside the swap: **$379**. Another **$162** went to terminal and protocol fees charged on top. We find those by reconciling every lamport that left the wallet. Tips and priority fees were tiny.
>
> "Every row is graded. 33 swaps had no reliable pre-trade price: thin pools, flagged trades, stale references. So they're shown with the reason and **left out of the total**. We don't guess."

## 0:50–1:40 · One sandwich, proven

**Screen:**
1. In **Worst fills**, click row 3, **SOL → Zhaki · Sandwiched**.
2. Scroll the drawer to **Price around the fill**, then to **Sandwich evidence**.
3. Click one **Solscan tx** link and show it for two seconds, then return.

**Say:**
> "Here's one fill: $253 of SOL into a memecoin on PumpSwap. The reference is other traders' buys and sells in this pool, in earlier slots only, each with a Solscan link. The chart is CoinGecko's 15-second candles for this pool. The dashed line is the pre-trade price; the spike is where this fill landed, **14% worse**.
>
> "Why? Same slot, positions **228, 229, 230** in the block. One address bought 18.9 SOL of the token right before this trade, and sold it back right after. We read those block positions from Solana RPC, because CoinGecko gives the slot but not the order. The attacker made **0.24 SOL, $17.12**. Nobody else traded in between, so all of it is attributed here. That's a lower bound."

## 1:40–2:20 · Fix it

**Screen:**
1. Close the drawer.
2. Point at the **Cap slippage at 0.50%** recommendation, then click **Build & simulate**.
3. Show the **Simulation succeeded** box and the "Simulated, nothing was signed or sent" banner.

**Say:**
> "What should change? Across 30 Jupiter fills we decoded, 90% landed within 0.01% of the quote. So a 0.5% cap costs nothing in normal trading, and this sandwich would have **reverted** instead of filling.
>
> "One tap builds the real Jupiter swap for this wallet, same pair, at that cap, and runs it through `simulateTransaction` on mainnet. It's clearly labelled as a simulation. Nothing is signed, nothing is sent, and no funds are needed."

## 2:20–2:55 · Share and methodology

**Screen:**
1. Click **Connect** and approve the sign-in in Phantom; show the empty state for your own empty wallet.
2. Switch to the share card tab.
3. Click **Methodology** and scroll to the calibration chart.

**Say:**
> "Owners can sign in with Solana, which is free message signing, and publish a share card. The server recomputes every number, so a card can't be faked.
>
> "And the method is open. On deep pools the benchmark should recover the pool's fee: Orca's 4 basis points measures 5.2, and Raydium's 25 measures 25.3. Every parameter and limit is written down.
>
> "Fill Report: what your swaps really cost, and the proof. Data by CoinGecko API."

---

## Backup plan

- **Live API slow or failing:** stay on the sample wallets. They load from saved reports, and each has a "Run it live" link if a judge asks.
- **Phantom not available:** skip the sign-in and say "Connect + Sign-In With Solana is here", pointing at the button. Show the share card tab.
- **Simulation error** (for example the wallet's SOL balance changed): the panel shows the error text. Say "the simulation runs against today's balance" and move on. The recommendation and its evidence still stand.

## Timing check

Narration word counts per section, at 140 wpm, plus a few seconds of silent clicking in each:

| Section | Slot | Words | Spoken at 140 wpm |
|---|---|---|---|
| The number | 0:00–0:20 | 51 | 22 s |
| Where it went | 0:20–0:50 | 73 | 31 s |
| One sandwich | 0:50–1:40 | 123 | 53 s |
| Fix it | 1:40–2:20 | 73 | 31 s |
| Share + methodology | 2:20–2:55 | 74 | 32 s |
| **Total** | | **394** | **2 min 49 s** |

Each section runs 1–3 s past its nominal slot, but the total stays under 3:00. If a take runs long, cut "Tips and priority fees were tiny." at 0:20.
