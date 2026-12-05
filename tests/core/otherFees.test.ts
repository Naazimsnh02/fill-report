import { describe, expect, it } from "vitest";
import { attributeOtherFees } from "@/lib/core/otherFees";

// Notional of 1.6 SOL = 1_600_000_000 lamports → 3% cap = 48_000_000 lamports.
const base = { notionalLamports: 1_600_000_000, swapFullyKnown: true };

describe("attributeOtherFees", () => {
  it("terminal transfer + small negative residual are counted as fees (real PumpSwap buy pattern)", () => {
    // 7_200_000 sent to an unregistered account (0.45%) + 796_002 unexplained outflow (0.05%)
    const r = attributeOtherFees({ ...base, residualLamports: -796_002, transfersOutLamports: 7_200_000 });
    expect(r.status).toBe("attributed");
    expect(r.countedLamports).toBe(7_996_002);
    expect(r.residualOutLamports).toBe(796_002);
  });

  it("residual within ±10k lamports is reconciled; transfers still count", () => {
    const r = attributeOtherFees({ ...base, residualLamports: -9_000, transfersOutLamports: 5_000_000 });
    expect(r.status).toBe("reconciled");
    expect(r.countedLamports).toBe(5_000_000);
    expect(r.residualOutLamports).toBe(0);
  });

  it("outflows above 3% of notional are not fees: shown as residual, never counted", () => {
    const r = attributeOtherFees({ ...base, residualLamports: -60_000_000, transfersOutLamports: 0 });
    expect(r.status).toBe("residual");
    expect(r.countedLamports).toBe(0);
  });

  it("an unexplained inflow is never a cost", () => {
    const r = attributeOtherFees({ ...base, residualLamports: 3_900_000_000, transfersOutLamports: 0 });
    expect(r.status).toBe("residual");
    expect(r.countedLamports).toBe(0);
  });

  it("unknown notional → nothing attributed", () => {
    const r = attributeOtherFees({ notionalLamports: null, swapFullyKnown: true, residualLamports: -796_002, transfersOutLamports: 7_200_000 });
    expect(r.countedLamports).toBe(0);
    expect(r.status).toBe("residual");
  });

  it("cyclic / anomalous swaps are unavailable", () => {
    const r = attributeOtherFees({ ...base, swapFullyKnown: false, residualLamports: -1, transfersOutLamports: 1 });
    expect(r.status).toBe("unavailable");
    expect(r.countedLamports).toBe(0);
  });

  it("exactly at the cap is still a fee (≤)", () => {
    const r = attributeOtherFees({ ...base, residualLamports: -48_000_000, transfersOutLamports: 0 });
    expect(r.status).toBe("attributed");
    expect(r.countedLamports).toBe(48_000_000);
  });
});
