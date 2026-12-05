import { readFileSync } from "node:fs";
import { join } from "node:path";
import { base58 } from "@scure/base";
import { describe, expect, it } from "vitest";
import {
  decodeComputeBudget,
  legacyPriorityFee,
  parseTransactionCosts,
  reconcileSol,
  type RawInstruction,
  type RawTransactionResult,
} from "@/lib/solana/fees";
import { PROGRAMS } from "@/lib/solana/programs";
import { TIP_ACCOUNTS, lookupTipAccount } from "@/lib/solana/tipAccounts";

/**
 * Fixtures are real mainnet getTransaction results (jsonParsed, maxSupportedTransactionVersion 1,
 * commitment confirmed), fetched 2026-12-05 with only meta.logMessages removed.
 * Tests that need a shape not found on mainnet build it by mutating a clone of a real fixture
 * and are named "synthetic".
 */
const load = (name: string): RawTransactionResult =>
  JSON.parse(readFileSync(join(__dirname, "..", "fixtures", "rpc", `${name}.json`), "utf8"));
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const payerOf = (tx: RawTransactionResult) => {
  const k = tx.transaction.message.accountKeys[0];
  return typeof k === "string" ? k : k.pubkey;
};

const ARB_WALLET = "4XBqViD1XYF1qHrErrsXBzDrCapvP9fEFX4LPjXZi9YU";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

describe("fees: v1 transactions (SIMD-0385)", () => {
  it("takes the priority fee from transactionConfig as a lamport total", () => {
    const c = parseTransactionCosts(load("v1-jupiter-route-arb"), ARB_WALLET);
    expect(c.version).toBe(1);
    expect(c.signature).toBe("21FWrm7rjvch8rTFok9r1HtQ2W9U38hB6cyKKP1rSNuhANAiWDeiioHMdoLVZi4kiCjDrCNRVSRNz9nYg2jYZXDi");
    expect(c.transactionIndex).toBe(564);
    expect(c.totalFeeLamports).toBe(11131);
    expect(c.baseFeeLamports).toBe(5000);
    expect(c.priorityFeeLamports).toBe(6131);
    expect(c.expectedPriorityFeeLamports).toBe(6131);
    expect(c.priorityFeeSource).toBe("transactionConfig");
    expect(c.computeUnitLimit).toBe(246711);
    expect(c.computeUnitLimitSource).toBe("transactionConfig");
    expect(c.computeUnitsConsumed).toBe(188932);
    expect(c.computeUnitPriceMicroLamports).toBeNull();
    expect(c.warnings).toEqual([]);
  });

  it("ignores ComputeBudget instructions in a v1 tx (they are no-ops)", () => {
    const tx = load("v1-failed-computebudget-noop");
    // The no-op ComputeBudget instructions decode to something...
    const cb = decodeComputeBudget(tx.transaction.message.instructions);
    expect(cb.computeUnitLimit).not.toBeNull();
    expect(cb.computeUnitPriceMicroLamports).not.toBeNull();
    // ...but the fee follows transactionConfig only.
    const c = parseTransactionCosts(tx, ARB_WALLET);
    expect(c.priorityFeeSource).toBe("transactionConfig");
    expect(c.priorityFeeLamports).toBe(5001);
    expect(c.expectedPriorityFeeLamports).toBe(5001);
    expect(c.computeUnitLimit).toBe(278041);
    expect(c.computeUnitLimit).not.toBe(cb.computeUnitLimit);
    expect(c.warnings.some((w) => w.includes("differs"))).toBe(false);
  });
});

describe("fees: legacy / v0 ComputeBudget decoding", () => {
  it("decodes SetComputeUnitLimit (2, u32 LE) and SetComputeUnitPrice (3, u64 LE) from raw base58 data", () => {
    const limit = base58.encode(Uint8Array.from([2, 0x40, 0x0d, 0x03, 0x00])); // 200_000
    const price = base58.encode(Uint8Array.from([3, 0x10, 0x27, 0, 0, 0, 0, 0, 0])); // 10_000
    const ixs: RawInstruction[] = [
      { programId: "ComputeBudget111111111111111111111111111111", accounts: [], data: limit },
      { programId: "ComputeBudget111111111111111111111111111111", accounts: [], data: price },
    ];
    expect(decodeComputeBudget(ixs)).toEqual({ computeUnitLimit: 200_000, computeUnitPriceMicroLamports: 10_000n });
  });

  it("rounds the legacy priority fee up: ceil(price * limit / 1e6)", () => {
    expect(legacyPriorityFee(1n, 1)).toBe(1);
    expect(legacyPriorityFee(1775n, 317702)).toBe(564);
    expect(legacyPriorityFee(0n, 1_400_000)).toBe(0);
    expect(legacyPriorityFee(1_000_000n, 3)).toBe(3);
  });

  it("v0: priority from ComputeBudget matches the charged fee", () => {
    const tx = load("v0-computebudget-jito-tip");
    const c = parseTransactionCosts(tx, payerOf(tx));
    expect(c.version).toBe(0);
    expect(c.priorityFeeSource).toBe("computeBudget");
    expect(c.computeUnitLimit).toBe(317702);
    expect(c.computeUnitLimitSource).toBe("computeBudget");
    expect(c.computeUnitPriceMicroLamports).toBe(1775);
    expect(c.expectedPriorityFeeLamports).toBe(564);
    expect(c.priorityFeeLamports).toBe(564);
    expect(c.totalFeeLamports).toBe(5564);
  });

  it("legacy: durable-nonce Pump.fun sell with ComputeBudget", () => {
    const tx = load("legacy-pumpfun-sell-close-ata");
    const c = parseTransactionCosts(tx, payerOf(tx));
    expect(c.version).toBe("legacy");
    expect(c.computeUnitLimit).toBe(59700);
    expect(c.computeUnitPriceMicroLamports).toBe(15750);
    expect(c.priorityFeeLamports).toBe(941);
    expect(c.expectedPriorityFeeLamports).toBe(941);
  });

  it("estimates the default CU limit when SetComputeUnitLimit is absent, and labels it", () => {
    const tx = load("v0-raydium-temp-wsol-seed");
    const c = parseTransactionCosts(tx, payerOf(tx));
    expect(c.computeUnitLimitSource).toBe("default-estimate");
    expect(c.priorityFeeLamports).toBe(0);
  });
});

describe("fees: base fee", () => {
  it("charges 5000 per signature for multi-signature transactions", () => {
    const legacy = load("legacy-two-signers-tip");
    const a = parseTransactionCosts(legacy, payerOf(legacy));
    expect(a.numSignatures).toBe(2);
    expect(a.baseFeeLamports).toBe(10000);
    expect(a.priorityFeeLamports).toBe(0);

    const v0 = load("v0-orca-two-signers-temp-wsol");
    const b = parseTransactionCosts(v0, payerOf(v0));
    expect(b.numSignatures).toBe(2);
    expect(b.baseFeeLamports).toBe(10000);
    expect(b.priorityFeeLamports).toBe(1000);
    expect(b.expectedPriorityFeeLamports).toBe(1000);
  });

  it("also charges precompile (Ed25519) signatures", () => {
    const tx = load("v0-ed25519-precompile");
    const c = parseTransactionCosts(tx, payerOf(tx));
    expect(c.numSignatures).toBe(1);
    expect(c.precompileSignatures).toBe(1);
    expect(c.baseFeeLamports).toBe(10000);
    expect(c.priorityFeeLamports).toBe(0);
    expect(c.warnings).toEqual([]);
  });
});

describe("fees: fee payer and tip attribution", () => {
  const tx = load("legacy-two-signers-tip");
  const FEE_PAYER = "G5GFpTfMFPU31nmXzu5C7198RqXiVC49ToUA1h5pGyph";
  const TIPPER = "568PDJzeXVCjG5sVmAaUV24h8iK5mxuHmSBaRkhtj6tC";

  it("does not attribute fees when the wallet is not the fee payer", () => {
    const c = parseTransactionCosts(tx, TIPPER);
    expect(c.feePayer).toBe(FEE_PAYER);
    expect(c.walletIsFeePayer).toBe(false);
    expect(c.sol.feePaid).toBe(0);
    expect(c.warnings.some((w) => w.includes("fee payer") && w.includes("not the wallet"))).toBe(true);
    // the tipper's own Jito tip is still theirs
    expect(c.tips).toHaveLength(1);
    expect(c.tips[0]).toMatchObject({ service: "Jito", kind: "jito-tip", lamports: 20363, inner: false });
    expect(c.tipLamports).toBe(20363);
  });

  it("does not count a tip that someone other than the wallet paid", () => {
    const c = parseTransactionCosts(tx, FEE_PAYER);
    expect(c.walletIsFeePayer).toBe(true);
    expect(c.tips).toEqual([]);
    expect(c.tipLamports).toBe(0);
    expect(c.sol.tipsPaid).toBe(0);
  });

  it("detects an outer Jito tip", () => {
    const t = load("v0-computebudget-jito-tip");
    const c = parseTransactionCosts(t, payerOf(t));
    expect(c.tips).toEqual([
      expect.objectContaining({ service: "Jito", account: "96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5", lamports: 1315, inner: false }),
    ]);
    expect(c.tipLamports).toBe(1315);
    expect(c.terminalFeeLamports).toBe(0);
  });

  it("detects a Jito tip made inside a CPI (synthetic: real tip moved into innerInstructions)", () => {
    const t = clone(load("v0-computebudget-jito-tip"));
    const ixs = t.transaction.message.instructions;
    const tipIdx = ixs.findIndex((i) => (i.parsed as { info?: { destination?: string } } | undefined)?.info?.destination === "96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5");
    expect(tipIdx).toBeGreaterThanOrEqual(0);
    const [tipIx] = ixs.splice(tipIdx, 1);
    const host = ixs.length - 1; // last top-level instruction (an unknown program)
    const inner = t.meta!.innerInstructions!;
    // indexes after the removed instruction shift down by one
    for (const g of inner) if (g.index > tipIdx) g.index -= 1;
    let group = inner.find((g) => g.index === host);
    if (!group) inner.push((group = { index: host, instructions: [] }));
    group.instructions.push({ ...tipIx, stackHeight: 2 });

    const c = parseTransactionCosts(t, payerOf(t));
    expect(c.tips).toHaveLength(1);
    expect(c.tips[0]).toMatchObject({ service: "Jito", lamports: 1315, inner: true });
    expect(c.sol.tipsPaid).toBe(1315);
  });

  it("flags a tip paid via transferWithSeed from a wallet-derived account (synthetic)", () => {
    const t = clone(load("v0-computebudget-jito-tip"));
    const wallet = payerOf(t);
    const ix = t.transaction.message.instructions.find(
      (i) => (i.parsed as { type?: string; info?: { destination?: string } } | undefined)?.info?.destination === "96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5",
    )!;
    const p = ix.parsed as { type: string; info: Record<string, unknown> };
    p.type = "transferWithSeed";
    p.info = { ...p.info, source: "Derived1111111111111111111111111111111111111", sourceBase: wallet, sourceSeed: "x", sourceOwner: "11111111111111111111111111111111" };
    const c = parseTransactionCosts(t, wallet);
    expect(c.tips).toHaveLength(1);
    expect(c.tips[0].fromDerivedAccount).toBe(true);
    expect(c.tipLamports).toBe(1315);
    // not deducted from the wallet's own balance in the reconciliation
    expect(c.sol.tipsPaid).toBe(0);
    expect(c.warnings.some((w) => w.includes("wallet-derived"))).toBe(true);
  });

  it("decodes unparsed System transfers (json encoding fallback) (synthetic)", () => {
    const t = clone(load("v0-computebudget-jito-tip"));
    const ix = t.transaction.message.instructions.find(
      (i) => (i.parsed as { info?: { destination?: string } } | undefined)?.info?.destination === "96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5",
    )!;
    const data = new Uint8Array(12);
    data[0] = 2;
    new DataView(data.buffer).setBigUint64(4, 1315n, true);
    delete ix.parsed;
    delete ix.program;
    ix.accounts = [payerOf(t), "96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5"];
    ix.data = base58.encode(data);
    const c = parseTransactionCosts(t, payerOf(t));
    expect(c.tipLamports).toBe(1315);
  });
});

describe("fees: failed transactions", () => {
  it("charges the fee but no tips, transfers or swap legs (rolled back)", () => {
    const tx = load("v1-failed-reverted-tips");
    const c = parseTransactionCosts(tx, payerOf(tx));
    expect(c.failed).toBe(true);
    expect(c.totalFeeLamports).toBe(5000);
    expect(c.tips).toEqual([]);
    expect(c.tipLamports).toBe(0);
    expect(c.sol.nativeDelta).toBe(-5000);
    expect(c.sol.otherTransfersOut).toEqual([]);
    expect(c.sol.otherTransfersOutLamports).toBe(0);
    expect(c.warnings.some((w) => w.includes("rolled back"))).toBe(true);
    expect(reconcileSol(c, 0n)).toMatchObject({ residualLamports: 0n, status: "reconciled" });
  });

  it("does not decode a Jupiter route that did not execute", () => {
    const c = parseTransactionCosts(load("v1-failed-computebudget-noop"), ARB_WALLET);
    expect(c.failed).toBe(true);
    expect(c.jupiter).toBeNull();
    expect(c.jupiterNote).toMatch(/failed/);
  });
});

describe("fees: router / program labelling", () => {
  const routerOf = (name: string) => {
    const tx = load(name);
    return parseTransactionCosts(tx, payerOf(tx)).router;
  };
  it("labels the top-level aggregator", () => {
    expect(routerOf("v1-jupiter-route-arb")).toBe("Jupiter v6");
    expect(routerOf("v1-okx-router")).toBe("OKX DEX Router (aggregation proxy)");
  });
  it("falls back to the first known top-level venue", () => {
    expect(routerOf("v0-orca-two-signers-temp-wsol")).toBe("Orca Whirlpool");
    expect(routerOf("v0-raydium-temp-wsol-seed")).toBe("Raydium AMM v4");
    expect(routerOf("legacy-pumpfun-sell-close-ata")).toBe("Pump.fun");
    // unknown bot program first, Pump.fun later at top level
    expect(routerOf("v1-failed-reverted-tips")).toBe("Pump.fun");
  });
  it("returns null rather than guessing when no top-level program is known", () => {
    expect(routerOf("v1-terminal-pumpfun-buy")).toBeNull();
    expect(routerOf("v0-computebudget-jito-tip")).toBeNull();
  });
  it("lists top-level and inner programs once, with labels where known", () => {
    const c = parseTransactionCosts(load("v1-jupiter-route-arb"), ARB_WALLET);
    const ids = c.programs.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(c.programs).toContainEqual({ id: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4", label: "Jupiter v6" });
    expect(c.programs).toContainEqual({ id: "9H6tua7jkLhdm3w8BvgpTn5LZNU7g4ZynDmCiNN3q6Rp", label: "HumidiFi" });
    expect(c.programs).toContainEqual({ id: "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK", label: "Raydium CLMM" });
    expect(c.programs.some((p) => p.label === null)).toBe(true);
  });
});

describe("fees: Jupiter v6 decode (self-validating)", () => {
  it("decodes `route` and checks in_amount against the source account movement", () => {
    const c = parseTransactionCosts(load("v1-jupiter-route-arb"), ARB_WALLET);
    expect(c.jupiter).toMatchObject({
      instruction: "route",
      mode: "ExactIn",
      inAmountRaw: "16044295",
      quotedOutAmountRaw: "16044295",
      slippageBps: 0,
      platformFeeBps: 0,
      inputMint: USDC,
      outputMint: USDC,
      inAmountRawObserved: "16044295",
    });
  });

  it("decodes `route_v2` (fields at the front, u16 platform fee, positive slippage)", () => {
    const c = parseTransactionCosts(load("v1-jupiter-route-v2"), ARB_WALLET);
    expect(c.jupiter).toMatchObject({
      instruction: "route_v2",
      mode: "ExactIn",
      inAmountRaw: "225442619",
      quotedOutAmountRaw: "226575496",
      slippageBps: 50,
      platformFeeBps: 0,
      positiveSlippageBps: 0,
      inAmountRawObserved: "225442619",
      outAmountRawObserved: "225451000",
    });
  });

  it("refuses the decode when in_amount does not match what moved (synthetic: tampered data)", () => {
    const tx = clone(load("v1-jupiter-route-v2"));
    const ix = tx.transaction.message.instructions.find((i) => i.programId === "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4")!;
    const d = base58.decode(ix.data!);
    d[9] ^= 0x01; // change in_amount by 256 raw units
    ix.data = base58.encode(d);
    const c = parseTransactionCosts(tx, ARB_WALLET);
    expect(c.jupiter).toBeNull();
    expect(c.jupiterNote).toMatch(/does not match on-chain movement/);
  });

  it("refuses the decode when the swapper is not the wallet", () => {
    const tx = load("v1-jupiter-route-v2");
    const c = parseTransactionCosts(tx, "11111111111111111111111111111111");
    expect(c.jupiter).toBeNull();
    expect(c.jupiterNote).toMatch(/user_transfer_authority/);
  });
});

describe("fees: SOL reconciliation", () => {
  it("temp wSOL account created with seed and closed in-tx round-trips (Raydium sell)", () => {
    const tx = load("v0-raydium-temp-wsol-seed");
    const c = parseTransactionCosts(tx, payerOf(tx));
    expect(c.sol.roundTripAccounts).toEqual(["GYcmSZbjVyudrpQ6onDwmnLZCtSrbFV4B9zt2xJTLfZo"]);
    expect(c.sol.rentDeposited).toBe(0);
    expect(c.sol.rentRefunded).toBe(0);
    expect(c.sol.otherTransfersOut).toEqual([{ destination: "FBJV4ZvnPkdTsJ4fVbrGQravGQQPdCqdeqDawj3cLRGD", lamports: 3590511, via: "system transfer" }]);
    expect(c.warnings.some((w) => w.includes("closed to FBJV4"))).toBe(true);
    // swap leg: 199,928 wSOL lamports came in from the pool
    const r = reconcileSol(c, 199_928n);
    expect(r).toEqual({ expectedDelta: -3_397_065n, observedDelta: -3_397_065n, residualLamports: 0n, status: "reconciled" });
  });

  it("temp wSOL account created with createAccount and closed in-tx round-trips (Orca buy, 2 signers)", () => {
    const tx = load("v0-orca-two-signers-temp-wsol");
    const c = parseTransactionCosts(tx, payerOf(tx));
    expect(c.sol.roundTripAccounts).toEqual(["A9p2jfTaPYTA9Mpm5nfhqNCDDkz3Kyiq8xaiu2Vuq9Ro"]);
    expect(c.sol.rentDeposited).toBe(0);
    expect(reconcileSol(c, -24_441_315n)).toMatchObject({ residualLamports: 0n, status: "reconciled" });
  });

  it("refunds rent when a pre-existing token account is closed (Pump.fun sell)", () => {
    const tx = load("legacy-pumpfun-sell-close-ata");
    const c = parseTransactionCosts(tx, payerOf(tx));
    expect(c.sol.rentRefunds).toEqual([{ account: "CDrr3CRLALFpY68tLBdB5sqcYWPAHNKN9E6cRbtzNA3W", lamports: 2039280, via: "closeAccount" }]);
    // independent source for the swap leg: the bonding curve's lamport change
    const keys = tx.transaction.message.accountKeys.map((k) => (typeof k === "string" ? k : k.pubkey));
    const curve = keys.indexOf("EEaQXC6sLR44U8tyVWUF3ZUFxoiFTkHEjg48E9PYo7Ay");
    const solOut = tx.meta!.preBalances[curve] - tx.meta!.postBalances[curve];
    expect(solOut).toBe(11_853_278);
    expect(reconcileSol(c, BigInt(solOut))).toMatchObject({ residualLamports: 0n, status: "reconciled" });
  });

  it("terminal buy: ATA rent deposited, temp wSOL round-trip, swap-leg and other transfers separated", () => {
    const tx = load("v1-terminal-pumpfun-buy");
    const c = parseTransactionCosts(tx, payerOf(tx));
    expect(c.sol.rentDeposits).toEqual([{ account: "8dSgTzKjMVaKczG9nxJRmtY5qzoL3pZXp4o31zP52quy", lamports: 1513840, via: "createAccount" }]);
    // the transfer+allocate+assign temp wSOL account is recognised as created in-tx
    expect(c.sol.roundTripAccounts).toEqual(["3ZZcSfGtzn1vE1ub1jmzjgJaY9FbkdAbsBKVDqSffbPd"]);
    expect(c.sol.internalTransfersOut).toBe(1_001_488_440);
    expect(c.sol.swapLegTransfersOut).toBe(990_000_000);
    expect(c.sol.otherTransfersOut).toEqual([{ destination: "J5XGHmzrRmnYWbmw45DbYkdZAU2bwERFZ11qCDXPvFB5", lamports: 10_000_000, via: "inner system transfer" }]);
    expect(c.sol.tipsPaid).toBe(100_000);
    expect(c.warnings).toEqual([]);
    const r = reconcileSol(c, -990_000_000n);
    expect(r).toEqual({ expectedDelta: -1_001_718_840n, observedDelta: -1_001_718_840n, residualLamports: 0n, status: "reconciled" });
  });

  it("reports a residual when SOL moved that no term explains", () => {
    const tx = load("legacy-two-signers-tip");
    const c = parseTransactionCosts(tx, payerOf(tx));
    const r = reconcileSol(c, 0n);
    expect(r.status).toBe("residual");
    expect(r.residualLamports).toBe(48_375_346n);
  });

  it("treats |residual| <= 10,000 lamports as reconciled", () => {
    const c = parseTransactionCosts(load("v1-jupiter-route-arb"), ARB_WALLET);
    expect(reconcileSol(c, 10_000n).status).toBe("reconciled");
    expect(reconcileSol(c, 10_001n).status).toBe("residual");
  });
});

describe("registries", () => {
  const isPubkey = (s: string) => {
    try {
      return base58.decode(s).length === 32;
    } catch {
      return false;
    }
  };

  it("tip accounts are valid, unique, sourced pubkeys", () => {
    const accounts = TIP_ACCOUNTS.map((t) => t.account);
    expect(new Set(accounts).size).toBe(accounts.length);
    for (const t of TIP_ACCOUNTS) {
      expect(isPubkey(t.account), t.account).toBe(true);
      expect(t.source.length).toBeGreaterThan(10);
      expect(["jito-tip", "landing-tip", "terminal-fee"]).toContain(t.kind);
    }
    expect(TIP_ACCOUNTS.filter((t) => t.kind === "jito-tip")).toHaveLength(8);
    expect(TIP_ACCOUNTS.filter((t) => t.kind === "terminal-fee")).toHaveLength(0);
    expect(lookupTipAccount("HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe")?.service).toBe("Jito");
    expect(lookupTipAccount("11111111111111111111111111111111")).toBeNull();
  });

  it("program ids are valid, unique, sourced pubkeys", () => {
    const ids = PROGRAMS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of PROGRAMS) {
      expect(isPubkey(p.id), p.id).toBe(true);
      expect(p.source.length).toBeGreaterThan(3);
    }
  });
});
