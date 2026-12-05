import Big from "big.js";
import { describe, expect, it } from "vitest";
import { buildSandwich, consistentWithCost, countedTier, findSandwichCandidates, sameProgramPlausible, verifyOrdering, SANDWICH_PARAMS } from "@/lib/core/sandwich";
import type { PoolTrade } from "@/lib/core/types";
import { ATTACKER, OTHER, PUMP, SOL, WALLET, leg, pt } from "./fixtures";

// Victim buys PUMP with 10 SOL at slot 1000. A = SOL, B = PUMP. SOL = $150.
const victim = leg({ txHash: "victim", fromToken: SOL, toToken: PUMP, fromAmount: "10", toAmount: "9000000", fromUsd: 150, toUsd: 0.00015 });
const front = (p: Partial<PoolTrade> = {}) =>
  pt({ txHash: "front", signer: ATTACKER, fromToken: SOL, toToken: PUMP, fromAmount: "5", toAmount: "5000000", slot: 1000, ...p });
const back = (p: Partial<PoolTrade> = {}) =>
  pt({ txHash: "back", signer: ATTACKER, fromToken: PUMP, toToken: SOL, fromAmount: "5000000", toAmount: "5.2", slot: 1000, ...p });

describe("findSandwichCandidates", () => {
  it("classic full-unwind sandwich: ratio 1, profit = 5.2 − 5 × 1 = 0.2 SOL", () => {
    const c = findSandwichCandidates(victim, [front(), back()], WALLET);
    expect(c).toHaveLength(1);
    expect(c[0].unwindRatio).toBe(1);
    expect(c[0].profitA.toString()).toBe("0.2");
    expect(c[0].sameSigner).toBe(true);
  });

  it("partial unwind 0.8: profit = 4.1 − 5 × 0.8 = 0.1 SOL", () => {
    const c = findSandwichCandidates(victim, [front(), back({ fromAmount: "4000000", toAmount: "4.1" })], WALLET);
    expect(c).toHaveLength(1);
    expect(c[0].unwindRatio).toBeCloseTo(0.8, 12);
    expect(c[0].profitA.toString()).toBe("0.1");
  });

  it("unwind bounds: 0.5 and 1.02 accepted, 0.4 and 1.05 rejected", () => {
    // 0.5: cost 2.5, out 2.6 → +0.1 ; 1.02: cost 5.1, out 5.3 → +0.2
    expect(findSandwichCandidates(victim, [front(), back({ fromAmount: "2500000", toAmount: "2.6" })], WALLET)).toHaveLength(1);
    expect(findSandwichCandidates(victim, [front(), back({ fromAmount: "5100000", toAmount: "5.3" })], WALLET)).toHaveLength(1);
    // 0.4: cost 2.0, out 3.0 (very profitable) → still rejected on ratio
    expect(findSandwichCandidates(victim, [front(), back({ fromAmount: "2000000", toAmount: "3" })], WALLET)).toHaveLength(0);
    // 1.05: cost 5.25, out 6 → rejected on ratio
    expect(findSandwichCandidates(victim, [front(), back({ fromAmount: "5250000", toAmount: "6" })], WALLET)).toHaveLength(0);
  });

  it("unprofitable or break-even pairs are rejected", () => {
    expect(findSandwichCandidates(victim, [front(), back({ toAmount: "4.9" })], WALLET)).toHaveLength(0); // −0.1
    expect(findSandwichCandidates(victim, [front(), back({ toAmount: "5" })], WALLET)).toHaveLength(0); // 0
  });

  it("slot window: front in [S−W, S], back in [S, S+W]", () => {
    const W = SANDWICH_PARAMS.windowSlots;
    expect(findSandwichCandidates(victim, [front({ slot: 1000 - W }), back({ slot: 1000 + W })], WALLET)).toHaveLength(1);
    expect(findSandwichCandidates(victim, [front({ slot: 999 - W }), back()], WALLET)).toHaveLength(0);
    expect(findSandwichCandidates(victim, [front(), back({ slot: 1001 + W })], WALLET)).toHaveLength(0);
    expect(findSandwichCandidates(victim, [front({ slot: 1001 }), back({ slot: 1002 })], WALLET)).toHaveLength(0);
  });

  it("direction matters: a B→A trade cannot be a front, an A→B trade cannot be a back", () => {
    const wrongFront = pt({ txHash: "wf", signer: ATTACKER, fromToken: PUMP, toToken: SOL, fromAmount: "5000000", toAmount: "5", slot: 1000 });
    const wrongBack = pt({ txHash: "wb", signer: ATTACKER, fromToken: SOL, toToken: PUMP, fromAmount: "5.2", toAmount: "5000000", slot: 1000 });
    expect(findSandwichCandidates(victim, [wrongFront, wrongBack], WALLET)).toHaveLength(0);
  });

  it("never uses the victim's own tx or any trade signed by the victim's wallet", () => {
    expect(findSandwichCandidates(victim, [front({ txHash: "victim" }), back()], WALLET)).toHaveLength(0);
    expect(findSandwichCandidates(victim, [front({ signer: WALLET }), back()], WALLET)).toHaveLength(0);
    expect(findSandwichCandidates(victim, [front(), back({ signer: WALLET })], WALLET)).toHaveLength(0);
  });

  it("different-signer pairs are kept (caller links by program) but rank after same-signer; closer unwind ranks first", () => {
    const f2 = front({ txHash: "f2", signer: OTHER });
    const c = findSandwichCandidates(victim, [f2, front(), back(), back({ txHash: "b2", fromAmount: "4500000", toAmount: "4.8" })], WALLET);
    // pairs: front/back (same, r=1), front/b2 (same, r=0.9), f2/back (diff, r=1), f2/b2 (diff, r=0.9)
    expect(c).toHaveLength(4);
    expect(c.map((x) => [x.front.txHash, x.back.txHash])).toEqual([["front", "back"], ["front", "b2"], ["f2", "back"], ["f2", "b2"]]);
  });

  it("skips zero/degenerate amounts without throwing", () => {
    expect(findSandwichCandidates(victim, [front({ toAmount: "0" }), back()], WALLET)).toHaveLength(0);
    expect(findSandwichCandidates(victim, [front(), back({ fromAmount: "0" })], WALLET)).toHaveLength(0);
  });
});

describe("verifyOrdering", () => {
  const at = (slot: number, idx: number | null) => ({ slot, idx });
  it("same slot, gaps ≤ 5 → confirmed (inclusive)", () => {
    expect(verifyOrdering(at(1000, 10), at(1000, 12), at(1000, 14))).toBe("confirmed");
    expect(verifyOrdering(at(1000, 5), at(1000, 10), at(1000, 15))).toBe("confirmed");
  });
  it("same slot but a gap > 5 → probable", () => {
    expect(verifyOrdering(at(1000, 3), at(1000, 10), at(1000, 11))).toBe("probable");
    expect(verifyOrdering(at(1000, 9), at(1000, 10), at(1000, 16))).toBe("probable");
  });
  it("wide sandwich across slots → probable (even with unknown positions)", () => {
    expect(verifyOrdering(at(999, 100), at(1000, 2), at(1000, 4))).toBe("probable");
    expect(verifyOrdering(at(998, null), at(1000, null), at(1001, null))).toBe("probable");
  });
  it("missing indices in a shared slot → unverified", () => {
    expect(verifyOrdering(at(1000, null), at(1000, 5), at(1000, 7))).toBe("unverified");
    expect(verifyOrdering(at(999, 1), at(1000, 5), at(1000, null))).toBe("unverified");
  });
  it("reversed or equal positions → rejected", () => {
    expect(verifyOrdering(at(1000, 12), at(1000, 10), at(1000, 14))).toBe("rejected");
    expect(verifyOrdering(at(1000, 8), at(1000, 10), at(1000, 9))).toBe("rejected");
    expect(verifyOrdering(at(1001, null), at(1000, null), at(1002, null))).toBe("rejected");
    expect(verifyOrdering(at(1000, 10), at(1000, 10), at(1000, 11))).toBe("rejected");
    // rejection wins over an unknown on the other side
    expect(verifyOrdering(at(1000, null), at(1000, 10), at(1000, 9))).toBe("rejected");
  });
});

describe("buildSandwich", () => {
  it("single victim: share 1, extraction = 0.2 SOL × $150 = $30", () => {
    const [cand] = findSandwichCandidates(victim, [front(), back()], WALLET);
    const s = buildSandwich({ leg: victim, candidate: cand, tier: "confirmed", linkedBy: "same-signer", idx: { front: 1, victim: 2, back: 3 }, poolTrades: [front(), back()] });
    expect(s.attackerProfitInput).toBe("0.200000000000");
    expect(s.attackerProfitUsd).toBeCloseTo(30, 10);
    expect(s.victimShare).toBe(1);
    expect(s.coVictims).toBe(0);
    expect(s.extractionUsd).toBeCloseTo(30, 10);
    expect(s.partial).toBe(false);
    expect(s.front.txIndex).toBe(1);
    expect(s.victim).toEqual({ txHash: "victim", slot: 1000, txIndex: 2 });
  });

  it("co-victims split pro rata by input volume; only same-direction trades inside the slot span count", () => {
    // front @999, back @1001. Co-victim 30 SOL @1000 → share = 10/(10+30) = 0.25 → extraction = $30 × 0.25 = $7.5
    // not counted: same-direction @1002 (outside span), opposite direction @1000, the victim tx, the attacker txs
    const F = front({ slot: 999 });
    const B = back({ slot: 1001 });
    const trades = [
      F,
      B,
      pt({ txHash: "co", signer: OTHER, fromToken: SOL, toToken: PUMP, fromAmount: "30", toAmount: "1", slot: 1000 }),
      pt({ txHash: "late", signer: OTHER, fromToken: SOL, toToken: PUMP, fromAmount: "100", toAmount: "1", slot: 1002 }),
      pt({ txHash: "opp", signer: OTHER, fromToken: PUMP, toToken: SOL, fromAmount: "100", toAmount: "1", slot: 1000 }),
      pt({ txHash: "victim", signer: WALLET, fromToken: SOL, toToken: PUMP, fromAmount: "10", toAmount: "1", slot: 1000 }),
    ];
    const [cand] = findSandwichCandidates(victim, trades, WALLET);
    const s = buildSandwich({ leg: victim, candidate: cand, tier: "probable", linkedBy: "same-signer", idx: { front: null, victim: null, back: null }, poolTrades: trades });
    expect(s.coVictims).toBe(1);
    expect(s.victimShare).toBe(0.25);
    expect(s.extractionUsd).toBeCloseTo(7.5, 10);
    expect(s.tier).toBe("probable");
  });

  it("partial flag below 98% unwind; ratio rounded to 4 dp", () => {
    // unwind 4 900 000 / 5 000 000 = 0.98 → not partial ; 4 890 000 → 0.978 → partial
    const full = findSandwichCandidates(victim, [front(), back({ fromAmount: "4900000", toAmount: "5" })], WALLET)[0];
    const part = findSandwichCandidates(victim, [front(), back({ fromAmount: "4890000", toAmount: "5" })], WALLET)[0];
    const mk = (c: typeof full) => buildSandwich({ leg: victim, candidate: c, tier: "confirmed", linkedBy: "same-signer", idx: { front: 1, victim: 2, back: 3 }, poolTrades: [] });
    expect(mk(full).partial).toBe(false);
    expect(mk(part).partial).toBe(true);
    expect(mk(part).unwindRatio).toBe(0.978);
  });

  it("no USD price → extraction null", () => {
    const L = { ...victim, fromUsd: null };
    const [cand] = findSandwichCandidates(L, [front(), back()], WALLET);
    const s = buildSandwich({ leg: L, candidate: cand, tier: "confirmed", linkedBy: "same-signer", idx: { front: 1, victim: 2, back: 3 }, poolTrades: [] });
    expect(s.attackerProfitUsd).toBeNull();
    expect(s.extractionUsd).toBeNull();
  });

  it("profit formula is exact in big.js for awkward decimals", () => {
    // front 3 SOL → 7 PUMP ; back 7 PUMP → 3.0000000001 SOL : profit = 3.0000000001 − 3 × (7/7) = 1e-10
    const c = findSandwichCandidates(victim, [front({ fromAmount: "3", toAmount: "7" }), back({ fromAmount: "7", toAmount: "3.0000000001" })], WALLET);
    expect(c).toHaveLength(1);
    expect(c[0].profitA.eq(new Big("1e-10"))).toBe(true);
  });
});

describe("linkage and counting policy", () => {
  const ok = { unwindRatio: 1, frontIn: "50", victimIn: "100", programInVictim: false };
  it("same-program links need a near-exact unwind, a non-dust front, and a program the victim didn't call", () => {
    expect(sameProgramPlausible(ok)).toBe(true);
    expect(sameProgramPlausible({ ...ok, unwindRatio: 0.979 })).toBe(false);
    expect(sameProgramPlausible({ ...ok, unwindRatio: 1.017 })).toBe(false); // the 41yXWy false positive
    expect(sameProgramPlausible({ ...ok, unwindRatio: 1.005 })).toBe(true);
    expect(sameProgramPlausible({ ...ok, frontIn: "24.9" })).toBe(false); // $4.93 front vs $167 victim is dust
    expect(sameProgramPlausible({ ...ok, frontIn: "25" })).toBe(true);
    expect(sameProgramPlausible({ ...ok, programInVictim: true })).toBe(false); // shared trading terminal
  });

  it("a same-program 'probable' is a lead only; same-signer probable and any confirmed count", () => {
    expect(countedTier("probable", "same-program")).toBe("unverified");
    expect(countedTier("probable", "same-signer")).toBe("probable");
    expect(countedTier("confirmed", "same-program")).toBe("confirmed");
    expect(countedTier("unverified", "same-signer")).toBe("unverified");
  });

  it("extraction can't exceed the fill's own cost plus its band", () => {
    expect(consistentWithCost(1, 2, 0)).toBe(true);
    expect(consistentWithCost(3, 2, 0.5)).toBe(false);
    expect(consistentWithCost(2.4, 2, 0.5)).toBe(true);
    expect(consistentWithCost(0.03, -1.5, 0.2)).toBe(false); // victim leg filled better than the reference
    expect(consistentWithCost(null, 2, 0)).toBe(true);
    expect(consistentWithCost(1, null, null)).toBe(true);
  });
});
