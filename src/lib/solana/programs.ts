/**
 * Program ID -> label registry used for router / venue attribution.
 *
 * Only IDs with evidence are listed. Every entry was checked on 2026-12-05 to be
 * an executable program owned by the upgradeable BPF loader on mainnet
 * (getMultipleAccounts), and its label comes from the `source` noted on the entry.
 * The main source for venues is Jupiter's own program-id-to-label map
 * (https://lite-api.jup.ag/swap/v1/program-id-to-label); labels follow it, with
 * a version or product name added where Jupiter's label is ambiguous.
 *
 * A program missing from this list is reported with `label: null`, which means
 * "unknown", not "not a DEX".
 */

export type ProgramKind = "aggregator" | "venue" | "launchpad" | "infra";

export interface ProgramEntry {
  id: string;
  label: string;
  kind: ProgramKind;
  source: string;
}

const JUP_LABELS = "Jupiter program-id-to-label map (lite-api.jup.ag/swap/v1/program-id-to-label), fetched 2026-12-05; executable on mainnet";

export const PROGRAMS: readonly ProgramEntry[] = [
  // Aggregators / routers
  {
    id: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4",
    label: "Jupiter v6",
    kind: "aggregator",
    source: "Jupiter v6 on-chain Anchor IDL (account C88XWfp26heEmDkmfSzeXP7Fd7GQJ2j9dDTUsyiZbUTa, metadata.name 'jupiter'); developers.jup.ag",
  },
  {
    id: "61DFfeTKM7trxYcPQCM78bJ794ddZprZpAwAnLiwTpYH",
    label: "Jupiter Order Engine (JupiterZ RFQ)",
    kind: "aggregator",
    source: "https://developers.jup.ag/docs/swap/routing/rfq/v1/settlement",
  },
  {
    id: "6m2CDdhRgxpH4WjvdzxAYbGxwdGUz5MziiL5jek2kBma",
    label: "OKX DEX Router",
    kind: "aggregator",
    source: "https://github.com/okxlabs/DEX-Router-Solana-V1 (README: mainnet program ID)",
  },
  {
    id: "proVF4pMXVaYqmy4NjniPh4pqKNfMmsihgd4wdkCX3u",
    label: "OKX DEX Router (aggregation proxy)",
    kind: "aggregator",
    source: "https://www.helius.dev/parsed-data/okx/dex-router and https://docs.bitquery.io/docs/blockchain/Solana/okx-dex-solana-api/",
  },

  // AMMs / order books
  { id: "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8", label: "Raydium AMM v4", kind: "venue", source: JUP_LABELS },
  { id: "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK", label: "Raydium CLMM", kind: "venue", source: JUP_LABELS },
  { id: "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C", label: "Raydium CPMM", kind: "venue", source: JUP_LABELS },
  { id: "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc", label: "Orca Whirlpool", kind: "venue", source: JUP_LABELS },
  { id: "9W959DqEETiGZocYWCQPaJ6sBmUzgfxXfqGeTEdp3aQP", label: "Orca V2", kind: "venue", source: JUP_LABELS },
  { id: "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo", label: "Meteora DLMM", kind: "venue", source: JUP_LABELS },
  { id: "dPro1D5wiqnGMH8vMDG23jh35btTHoWdyqXjqkqxe8n", label: "Meteora DLMM Pro", kind: "venue", source: JUP_LABELS },
  { id: "Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB", label: "Meteora DAMM v1", kind: "venue", source: JUP_LABELS },
  { id: "cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG", label: "Meteora DAMM v2", kind: "venue", source: JUP_LABELS },
  { id: "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA", label: "PumpSwap AMM", kind: "venue", source: JUP_LABELS + " (label 'Pump.fun Amm')" },
  { id: "PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY", label: "Phoenix", kind: "venue", source: JUP_LABELS },
  { id: "opnb2LAfJYbRMAHHvqjCwQxanZn7ReEHp1k81EohpZb", label: "OpenBook V2", kind: "venue", source: JUP_LABELS },
  { id: "MNFSTqtC93rEfYHB6hF82sKdZpUDFWkViLByLd1k1Ms", label: "Manifest", kind: "venue", source: JUP_LABELS },
  { id: "SoLFiHG9TfgtdUXUjWAxi3LtvYuFyDLVhBWxdMZxyCe", label: "SolFi", kind: "venue", source: JUP_LABELS },
  { id: "SV2EYYJyRz2YhfXwXnhNAevDEui5Q6yrfyo13WtupPF", label: "SolFi V2", kind: "venue", source: JUP_LABELS },
  { id: "9H6tua7jkLhdm3w8BvgpTn5LZNU7g4ZynDmCiNN3q6Rp", label: "HumidiFi", kind: "venue", source: JUP_LABELS },
  { id: "ZERor4xhbUycZ6gb9ntrhqscUcZmAbQDjEAtCf4hbZY", label: "ZeroFi", kind: "venue", source: JUP_LABELS },
  { id: "TessVdML9pBGgG9yGks7o4HewRaXVAMuoVj4x83GLQH", label: "TesseraV", kind: "venue", source: JUP_LABELS },
  { id: "obriQD1zbpyLz95G5n7nJe6a4DPjpFwa5XYPoNm113y", label: "Obric V2", kind: "venue", source: JUP_LABELS },
  { id: "goonuddtQRrWqqn5nFyczVKaie28f3kDkHWkHtURSLE", label: "GoonFi V2", kind: "venue", source: JUP_LABELS },

  // Launchpads / bonding curves
  { id: "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P", label: "Pump.fun", kind: "launchpad", source: JUP_LABELS },
  { id: "LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj", label: "Raydium LaunchLab", kind: "launchpad", source: JUP_LABELS },
  { id: "dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN", label: "Meteora Dynamic Bonding Curve", kind: "launchpad", source: JUP_LABELS },
  { id: "boop8hVGQGqehUK2iVEMEnMrL5RbjywRzHKBmBE7ry4", label: "Boop.fun", kind: "launchpad", source: JUP_LABELS },

  // Runtime / infrastructure programs (canonical addresses from the Solana docs)
  { id: "11111111111111111111111111111111", label: "System Program", kind: "infra", source: "https://solana.com/docs/core/programs" },
  { id: "ComputeBudget111111111111111111111111111111", label: "Compute Budget", kind: "infra", source: "https://solana.com/docs/core/fees" },
  { id: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", label: "SPL Token", kind: "infra", source: "https://solana.com/docs/tokens" },
  { id: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", label: "SPL Token-2022", kind: "infra", source: "https://solana.com/docs/tokens" },
  { id: "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", label: "Associated Token Account", kind: "infra", source: "https://solana.com/docs/tokens" },
  { id: "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr", label: "Memo", kind: "infra", source: "https://spl.solana.com/memo" },
  { id: "Ed25519SigVerify111111111111111111111111111", label: "Ed25519 precompile", kind: "infra", source: "https://solana.com/docs/core/programs" },
  { id: "KeccakSecp256k11111111111111111111111111111", label: "Secp256k1 precompile", kind: "infra", source: "https://solana.com/docs/core/programs" },
  { id: "Secp256r1SigVerify1111111111111111111111111", label: "Secp256r1 precompile", kind: "infra", source: "SIMD-0075" },
  { id: "AddressLookupTab1e1111111111111111111111111", label: "Address Lookup Table", kind: "infra", source: "https://solana.com/docs/core/programs" },
];

const INDEX: ReadonlyMap<string, ProgramEntry> = new Map(PROGRAMS.map((p) => [p.id, p]));

export function lookupProgram(id: string): ProgramEntry | null {
  return INDEX.get(id) ?? null;
}

export function programLabel(id: string): string | null {
  return INDEX.get(id)?.label ?? null;
}

export const JUPITER_V6 = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
export const SYSTEM_PROGRAM = "11111111111111111111111111111111";
export const COMPUTE_BUDGET_PROGRAM = "ComputeBudget111111111111111111111111111111";
export const ED25519_PRECOMPILE = "Ed25519SigVerify111111111111111111111111111";
export const SECP256K1_PRECOMPILE = "KeccakSecp256k11111111111111111111111111111";
export const SECP256R1_PRECOMPILE = "Secp256r1SigVerify1111111111111111111111111";
export const WSOL_MINT = "So11111111111111111111111111111111111111112";
