import { describe, expect, it } from "vitest";
import { buildSwap, detectBot, groupSwaps, parseIxIndex, toLeg, toPoolTrade } from "@/lib/core/swaps";
import type { Swap } from "@/lib/core/types";
import { OTHER, PUMP, SOL, USDC, WALLET, XTK, raw, swap } from "./fixtures";

describe("parseIxIndex", () => {
  it("reads the second-to-last underscore field", () => {
    expect(parseIxIndex("solana_312345678_5abcXYZ_7_1700000000")).toBe(7);
    expect(parseIxIndex("solana_1_tx_0_1")).toBe(0);
    expect(parseIxIndex("solana_1_tx_12_1")).toBe(12);
  });
  it("falls back to 0 on malformed ids", () => {
    expect(parseIxIndex("garbage")).toBe(0);
    expect(parseIxIndex("a_b")).toBe(0);
    expect(parseIxIndex("solana_1_tx_x_1")).toBe(0);
    expect(parseIxIndex("solana_1_tx_1.5_1")).toBe(0);
  });
});

describe("toLeg / toPoolTrade", () => {
  it("maps CoinGecko attributes, parses timestamps (UTC) and nullable USD", () => {
    const t = raw({ tx: "T", ix: 4, from: SOL, to: USDC, fromAmount: "1.5", toAmount: "150", fromUsd: "100", toUsd: null, ts: "2025-01-01T00:00:10Z" });
    const l = toLeg(t);
    // 2025-01-01T00:00:00Z = 1735689600
    expect(l.timestamp).toBe(1735689610);
    expect(l.ixIndex).toBe(4);
    expect(l.fromUsd).toBe(100);
    expect(l.toUsd).toBeNull();
    expect(l.anomalous).toBe(false);
    expect(l.fromAmount).toBe("1.5"); // amounts stay exact strings
    const p = toPoolTrade({ ...t, attributes: { ...t.attributes, volume_in_usd: "abc", is_anomalous: true } });
    expect(p.volumeUsd).toBeNull();
    expect(p.anomalous).toBe(true);
    expect(p.timestamp).toBe(1735689610);
  });
  it("defaults pool and dex when absent", () => {
    const t = raw({ tx: "T", ix: 0, from: SOL, to: USDC, fromAmount: "1", toAmount: "1" });
    delete t.attributes.pool_address;
    delete t.attributes.pool_dex;
    const l = toLeg(t);
    expect(l.pool).toBe("");
    expect(l.dex).toBe("unknown");
  });
});

describe("groupSwaps / buildSwap", () => {
  it("multi-hop PUMP→SOL→USDC nets the intermediate SOL out and orders hops by ixIndex", () => {
    // ix3: 1 000 000 PUMP → 0.5 SOL ; ix5: 0.5 SOL → 75 USDC
    // net: PUMP −1e6, SOL 0, USDC +75 → multi, input PUMP 1e6, output USDC 75
    // notional = 1e6 × $7.5e-5 = $75, scale = net/gross = 1
    const trades = [
      raw({ tx: "M", ix: 5, from: SOL, to: USDC, fromAmount: "0.5", toAmount: "75", fromUsd: "150" }),
      raw({ tx: "M", ix: 3, from: PUMP, to: SOL, fromAmount: "1000000", toAmount: "0.5", fromUsd: "0.000075" }),
    ];
    const [s] = groupSwaps(trades, WALLET);
    expect(s.shape).toBe("multi");
    expect(s.legs.map((l) => l.ixIndex)).toEqual([3, 5]);
    expect(s.inputToken).toBe(PUMP);
    expect(s.outputToken).toBe(USDC);
    expect(s.inputAmount).toBe("1000000");
    expect(s.outputAmount).toBe("75");
    expect(s.notionalUsd).toBeCloseTo(75, 9);
  });

  it("route dust within 1e-6 of gross flow is ignored; a real leftover makes it irreducible (cyclic)", () => {
    // SOL: +0.5 in, −0.4999999 out → net 1e-7, gross 0.9999999 → tolerance 9.999999e-7 → dust
    const dust = buildSwap("D", [
      toLeg(raw({ tx: "D", ix: 0, from: PUMP, to: SOL, fromAmount: "1000000", toAmount: "0.5" })),
      toLeg(raw({ tx: "D", ix: 1, from: SOL, to: USDC, fromAmount: "0.4999999", toAmount: "75" })),
    ]);
    expect(dust.shape).toBe("multi");
    expect(dust.outputToken).toBe(USDC);
    // SOL leftover 0.01 (1% of gross) → two outputs → irreducible → cyclic, described by first in / last out
    const left = buildSwap("L", [
      toLeg(raw({ tx: "L", ix: 0, from: PUMP, to: SOL, fromAmount: "1000000", toAmount: "0.5" })),
      toLeg(raw({ tx: "L", ix: 1, from: SOL, to: USDC, fromAmount: "0.49", toAmount: "73.5" })),
    ]);
    expect(left.shape).toBe("cyclic");
    expect(left.inputToken).toBe(PUMP);
    expect(left.outputToken).toBe(USDC);
  });

  it("a small intermediate leak (≤ 1% of its gross flow) still reduces to one input and one output", () => {
    // SOL: +0.5 in, −0.4985 out → leftover 0.0015 = 0.15% of gross ~0.9985 → multi PUMP → USDC
    const leak = buildSwap("K", [
      toLeg(raw({ tx: "K", ix: 0, from: PUMP, to: SOL, fromAmount: "1000000", toAmount: "0.5" })),
      toLeg(raw({ tx: "K", ix: 1, from: SOL, to: USDC, fromAmount: "0.4985", toAmount: "74.7" })),
    ]);
    expect(leak.shape).toBe("multi");
    expect(leak.inputToken).toBe(PUMP);
    expect(leak.outputToken).toBe(USDC);
    // a real round trip with a small profit stays cyclic (input token == output token)
    const arb = buildSwap("A", [
      toLeg(raw({ tx: "A", ix: 0, from: SOL, to: PUMP, fromAmount: "1", toAmount: "1000000" })),
      toLeg(raw({ tx: "A", ix: 1, from: PUMP, to: SOL, fromAmount: "1000000", toAmount: "1.003" })),
    ]);
    expect(arb.shape).toBe("cyclic");
  });

  it("split route: same pair and direction in two pools", () => {
    // 1 SOL → 100 USDC + 2 SOL → 199 USDC → input 3 SOL, output 299 USDC; notional 3 × $100 = $300
    const [s] = groupSwaps(
      [
        raw({ tx: "S", ix: 1, from: SOL, to: USDC, fromAmount: "1", toAmount: "100", fromUsd: "100", pool: "P1" }),
        raw({ tx: "S", ix: 2, from: SOL, to: USDC, fromAmount: "2", toAmount: "199", fromUsd: "100", pool: "P2" }),
      ],
      WALLET,
    );
    expect(s.shape).toBe("split");
    expect(s.inputAmount).toBe("3");
    expect(s.outputAmount).toBe("299");
    expect(s.notionalUsd).toBeCloseTo(300, 9);
  });

  it("cyclic USDC→X→SOL→USDC: input/output both USDC, gross amounts, notional not scaled", () => {
    // net USDC = 100.5 − 100 = +0.5, X and SOL net 0 → no net input → cyclic
    // inputAmount = Σ USDC spent = 100 ; outputAmount = Σ USDC received = 100.5 ; notional = 100 × $1
    const [s] = groupSwaps(
      [
        raw({ tx: "C", ix: 0, from: USDC, to: XTK, fromAmount: "100", toAmount: "1000" }),
        raw({ tx: "C", ix: 1, from: XTK, to: SOL, fromAmount: "1000", toAmount: "0.67" }),
        raw({ tx: "C", ix: 2, from: SOL, to: USDC, fromAmount: "0.67", toAmount: "100.5" }),
      ],
      WALLET,
    );
    expect(s.shape).toBe("cyclic");
    expect(s.inputToken).toBe(USDC);
    expect(s.outputToken).toBe(USDC);
    expect(s.inputAmount).toBe("100");
    expect(s.outputAmount).toBe("100.5");
    expect(s.notionalUsd).toBeCloseTo(100, 9);
  });

  it("partial refund inside a route scales notional to the net input", () => {
    // USDC 100 → SOL 1 ; SOL 0.1 → USDC 10  ⇒ net USDC −90, SOL +0.9 → multi
    // notional = 100 × $1 × (90/100) = $90
    const s = buildSwap("R", [
      toLeg(raw({ tx: "R", ix: 0, from: USDC, to: SOL, fromAmount: "100", toAmount: "1", fromUsd: "1" })),
      toLeg(raw({ tx: "R", ix: 1, from: SOL, to: USDC, fromAmount: "0.1", toAmount: "10", fromUsd: "100" })),
    ]);
    expect(s.shape).toBe("multi");
    expect(s.inputAmount).toBe("90");
    expect(s.outputAmount).toBe("0.9");
    expect(s.notionalUsd).toBeCloseTo(90, 9);
  });

  it("notional falls back to the output value when the input's USD price is missing", () => {
    // 100 USDC received × $1 = $100
    const s = buildSwap("N", [toLeg(raw({ tx: "N", ix: 0, from: SOL, to: USDC, fromAmount: "1", toAmount: "100", fromUsd: null, toUsd: "1" }))]);
    expect(s.shape).toBe("simple");
    expect(s.notionalUsd).toBeCloseTo(100, 9);
  });

  it("notional is null when neither side has a USD price", () => {
    const s = buildSwap("N2", [toLeg(raw({ tx: "N2", ix: 0, from: SOL, to: USDC, fromAmount: "1", toAmount: "100", fromUsd: null, toUsd: null }))]);
    expect(s.notionalUsd).toBeNull();
  });

  it("ignores trades by other signers and dedupes identical ids", () => {
    const t = raw({ tx: "U", ix: 0, from: SOL, to: USDC, fromAmount: "1", toAmount: "100", fromUsd: "100" });
    const swaps = groupSwaps(
      [t, t, raw({ tx: "U", ix: 1, signer: OTHER, from: USDC, to: SOL, fromAmount: "100", toAmount: "1" }), raw({ tx: "Z", ix: 0, signer: OTHER, from: SOL, to: USDC, fromAmount: "1", toAmount: "1" })],
      WALLET,
    );
    expect(swaps).toHaveLength(1);
    expect(swaps[0].legs).toHaveLength(1);
    expect(swaps[0].inputAmount).toBe("1"); // not doubled
    expect(swaps[0].notionalUsd).toBeCloseTo(100, 9);
  });

  it("orders swaps newest first by slot, timestamp as tiebreak", () => {
    const swaps = groupSwaps(
      [
        raw({ tx: "a", ix: 0, slot: 10, from: SOL, to: USDC, fromAmount: "1", toAmount: "1", ts: "2025-01-01T00:00:50Z" }),
        raw({ tx: "b", ix: 0, slot: 12, from: SOL, to: USDC, fromAmount: "1", toAmount: "1", ts: "2025-01-01T00:00:00Z" }),
        raw({ tx: "c", ix: 0, slot: 12, from: SOL, to: USDC, fromAmount: "1", toAmount: "1", ts: "2025-01-01T00:00:01Z" }),
      ],
      WALLET,
    );
    expect(swaps.map((s) => s.txHash)).toEqual(["c", "b", "a"]);
  });

  it("keeps exact decimal amounts (no float drift) in net flows", () => {
    // 0.1 + 0.2 SOL in a split must be exactly "0.3"
    const s = buildSwap("E", [
      toLeg(raw({ tx: "E", ix: 0, from: SOL, to: USDC, fromAmount: "0.1", toAmount: "10" })),
      toLeg(raw({ tx: "E", ix: 1, from: SOL, to: USDC, fromAmount: "0.2", toAmount: "20" })),
    ]);
    expect(s.inputAmount).toBe("0.3");
  });
});

describe("detectBot", () => {
  const mk = (n: number, spanSec: number, cyclic = 0): Swap[] =>
    Array.from({ length: n }, (_, i) => swap({ timestamp: 1_000_000 - Math.round((i * spanSec) / Math.max(n - 1, 1)), shape: i < cyclic ? "cyclic" : "simple" }));

  it("flags > 500 swaps/day with ≥ 20 swaps", () => {
    // 25 swaps over 1 h → 600/day ; 20 swaps over 1 h → 480/day
    expect(detectBot(mk(25, 3600)).likely).toBe(true);
    expect(detectBot(mk(20, 3600)).likely).toBe(false);
  });
  it("flags ≥ 40% cyclic with ≥ 10 swaps", () => {
    expect(detectBot(mk(10, 86_400 * 30, 4)).reasons).toEqual(["40% of swaps are cyclic (arbitrage-like)"]);
    expect(detectBot(mk(10, 86_400 * 30, 3)).likely).toBe(false);
    expect(detectBot(mk(9, 86_400 * 30, 9)).likely).toBe(false);
  });
});
