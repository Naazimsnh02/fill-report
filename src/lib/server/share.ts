import "server-only";
import { summarise } from "@/lib/core/report";
import { sessionSecret } from "./env";
import { signToken, verifyToken } from "@/lib/siws/token";
import { analyzeSwap, medianSolUsd } from "./analyze";
import { loadSwaps, MAX_SWAPS } from "./report";

/** Compact, signed summary behind a share link. Numbers are recomputed on the server, never taken from the browser. */
export interface ShareCard {
  v: 1;
  wallet: string;
  fromSec: number;
  toSec: number;
  days: number;
  totalUsd: number;
  bandUsd: number;
  impactUsd: number;
  sandwichUsd: number;
  feesUsd: number; // priority + base
  tipsUsd: number;
  /** Terminal & protocol fees (absent on cards created before this field existed). */
  terminalUsd?: number;
  swapsAnalysed: number;
  swapsIncluded: number;
  volumeUsd: number;
  costBpsOfVolume: number | null;
  sandwiches: number;
  /** True when created by the wallet's owner after Sign-In With Solana; false for sample cards made with scripts/share-card.ts. */
  verifiedOwner: boolean;
  createdAt: number;
  exp: number;
}

const PURPOSE = "share-card";
const TTL_MS = 90 * 24 * 60 * 60 * 1000;

export async function buildShareCard(wallet: string, fromSec: number, toSec: number, opts: { verifiedOwner: boolean }): Promise<ShareCard> {
  const { swaps } = await loadSwaps(wallet, fromSec, toSec);
  const selected = swaps.slice(0, MAX_SWAPS);
  const solUsd = medianSolUsd(swaps);
  const rows = [];
  for (let i = 0; i < selected.length; i += 10) {
    rows.push(...(await Promise.all(selected.slice(i, i + 10).map((s) => analyzeSwap(s, wallet, solUsd)))));
  }
  const s = summarise(rows);
  const now = Date.now();
  return {
    v: 1,
    wallet,
    fromSec,
    toSec,
    days: Math.round((toSec - fromSec) / 86_400),
    totalUsd: s.totalUsd,
    bandUsd: s.bandUsd,
    impactUsd: s.breakdown.impactUsd,
    sandwichUsd: s.breakdown.sandwichUsd,
    feesUsd: s.breakdown.priorityUsd + s.breakdown.baseFeeUsd,
    tipsUsd: s.breakdown.tipsUsd,
    terminalUsd: s.breakdown.terminalFeeUsd,
    swapsAnalysed: s.swapsAnalysed,
    swapsIncluded: s.swapsIncluded,
    volumeUsd: s.volumeUsd,
    costBpsOfVolume: s.costBpsOfVolume,
    sandwiches: s.sandwiches.confirmed + s.sandwiches.probable,
    verifiedOwner: opts.verifiedOwner,
    createdAt: now,
    exp: now + TTL_MS,
  };
}

export const signShareCard = (c: ShareCard) => signToken(c, sessionSecret(), PURPOSE);
export const readShareCard = (token: string) => verifyToken<ShareCard>(token, sessionSecret(), PURPOSE);
