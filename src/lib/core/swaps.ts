import Big from "./big";
import type { Leg, PoolTrade, Swap, SwapShape } from "./types";

/** Minimal CoinGecko trade shape this module needs (decoupled from zod types). */
export interface RawTrade {
  id: string;
  attributes: {
    block_number: number;
    block_timestamp: string;
    tx_hash: string;
    tx_from_address: string;
    from_token_address: string;
    to_token_address: string;
    from_token_amount: string;
    to_token_amount: string;
    price_from_in_usd?: string | null;
    price_to_in_usd?: string | null;
    volume_in_usd?: string | null;
    is_anomalous?: boolean;
    pool_address?: string;
    pool_dex?: string;
  };
}

const num = (s: string | null | undefined): number | null => {
  if (s === null || s === undefined || s === "") return null;
  const n = Number(s);
  // CoinGecko reports 0 when it has no price; treat that as missing, never as free.
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * CoinGecko trade ids look like `solana_{slot}_{txHash}_{ixIndex}_{ingestTs}`.
 * The instruction index orders hops inside one transaction.
 */
export function parseIxIndex(id: string): number {
  const parts = id.split("_");
  const ix = Number(parts[parts.length - 2]);
  return Number.isInteger(ix) ? ix : 0;
}

export function toLeg(t: RawTrade): Leg {
  const a = t.attributes;
  return {
    id: t.id,
    txHash: a.tx_hash,
    slot: a.block_number,
    timestamp: Math.floor(Date.parse(a.block_timestamp) / 1000),
    ixIndex: parseIxIndex(t.id),
    pool: a.pool_address ?? "",
    dex: a.pool_dex ?? "unknown",
    signer: a.tx_from_address,
    fromToken: a.from_token_address,
    toToken: a.to_token_address,
    fromAmount: a.from_token_amount,
    toAmount: a.to_token_amount,
    fromUsd: num(a.price_from_in_usd),
    toUsd: num(a.price_to_in_usd),
    volumeUsd: num(a.volume_in_usd),
    anomalous: Boolean(a.is_anomalous),
  };
}

export function toPoolTrade(t: RawTrade): PoolTrade {
  const a = t.attributes;
  return {
    id: t.id,
    txHash: a.tx_hash,
    slot: a.block_number,
    timestamp: Math.floor(Date.parse(a.block_timestamp) / 1000),
    signer: a.tx_from_address,
    fromToken: a.from_token_address,
    toToken: a.to_token_address,
    fromAmount: a.from_token_amount,
    toAmount: a.to_token_amount,
    volumeUsd: num(a.volume_in_usd),
    anomalous: Boolean(a.is_anomalous),
  };
}

/** Relative tolerance under which an intermediate token's net flow counts as zero (route dust). */
const DUST_REL = new Big("0.000001");
/**
 * Second pass: routes often leave a small remainder of the intermediate token in the wallet
 * (fees taken on top, rounding in split routes). Up to 1% of its gross flow still counts as
 * intermediate, but only if that reduces the swap to exactly one input and one output.
 */
const LEAK_REL = new Big("0.01");

/**
 * Group a wallet's trades into swaps (one per transaction) and work out what
 * the wallet actually spent and received, netting out intermediate hops.
 *
 *   net(token) = Σ toAmount (received) − Σ fromAmount (spent)
 *
 * shape:
 *   simple — one hop
 *   split  — several hops, all the same token pair and direction
 *   multi  — a route through intermediate tokens with one net input and one net output
 *   cyclic — net input token == net output token (arbitrage-like), or flows that
 *            don't reduce to one input and one output
 */
export function groupSwaps(trades: RawTrade[], wallet: string): Swap[] {
  const byTx = new Map<string, Leg[]>();
  for (const t of trades) {
    if (t.attributes.tx_from_address !== wallet) continue;
    const leg = toLeg(t);
    const list = byTx.get(leg.txHash);
    if (list) {
      if (!list.some((l) => l.id === leg.id)) list.push(leg);
    } else byTx.set(leg.txHash, [leg]);
  }

  const swaps: Swap[] = [];
  for (const [txHash, legs] of byTx) {
    legs.sort((a, b) => a.ixIndex - b.ixIndex);
    swaps.push(buildSwap(txHash, legs));
  }
  // Newest first, ordered by slot (never by 1-second timestamps alone).
  swaps.sort((a, b) => b.slot - a.slot || b.timestamp - a.timestamp);
  return swaps;
}

export function buildSwap(txHash: string, legs: Leg[]): Swap {
  const net = new Map<string, Big>();
  const gross = new Map<string, Big>();
  const add = (m: Map<string, Big>, k: string, v: Big) => m.set(k, (m.get(k) ?? new Big(0)).plus(v));
  for (const l of legs) {
    add(net, l.fromToken, new Big(l.fromAmount).neg());
    add(net, l.toToken, new Big(l.toAmount));
    add(gross, l.fromToken, new Big(l.fromAmount));
    add(gross, l.toToken, new Big(l.toAmount));
  }

  const split = (tol: Big) => {
    const ins: [string, Big][] = [];
    const outs: [string, Big][] = [];
    for (const [token, v] of net) {
      const g = gross.get(token) ?? new Big(0);
      if (g.eq(0) || v.abs().lte(g.times(tol))) continue; // intermediate token
      if (v.lt(0)) ins.push([token, v.neg()]);
      else outs.push([token, v]);
    }
    return { ins, outs };
  };
  let { ins: inputs, outs: outputs } = split(DUST_REL);
  if (!(inputs.length === 1 && outputs.length === 1) && legs.length > 1) {
    const loose = split(LEAK_REL);
    if (loose.ins.length === 1 && loose.outs.length === 1 && loose.ins[0][0] !== loose.outs[0][0]) ({ ins: inputs, outs: outputs } = loose);
  }

  const first = legs[0];
  const last = legs[legs.length - 1];
  let shape: SwapShape;
  let inputToken: string;
  let outputToken: string;
  let inputAmount: Big;
  let outputAmount: Big;

  if (inputs.length === 1 && outputs.length === 1) {
    [inputToken, inputAmount] = inputs[0];
    [outputToken, outputAmount] = outputs[0];
    if (legs.length === 1) shape = "simple";
    else if (legs.every((l) => l.fromToken === inputToken && l.toToken === outputToken)) shape = "split";
    else shape = "multi";
  } else {
    // Cyclic or irreducible: describe by the first hop's input and the last hop's output.
    shape = "cyclic";
    inputToken = first.fromToken;
    outputToken = last.toToken;
    inputAmount = legs.filter((l) => l.fromToken === inputToken).reduce((s, l) => s.plus(l.fromAmount), new Big(0));
    outputAmount = legs.filter((l) => l.toToken === outputToken).reduce((s, l) => s.plus(l.toAmount), new Big(0));
  }

  // Notional: USD value of what was spent, at CoinGecko's own trade prices.
  let notional: number | null = 0;
  for (const l of legs) {
    if (l.fromToken !== inputToken) continue;
    if (l.fromUsd === null) {
      notional = null;
      break;
    }
    notional += Number(l.fromAmount) * l.fromUsd;
  }
  if (notional === 0) notional = null;
  if (notional === null && shape !== "cyclic") {
    // Fall back to the USD value of what was received when the input price is missing.
    const outLegs = legs.filter((l) => l.toToken === outputToken);
    if (outLegs.length && outLegs.every((l) => l.toUsd !== null)) {
      const grossOut = outLegs.reduce((s, l) => s.plus(l.toAmount), new Big(0));
      const usdOut = outLegs.reduce((s, l) => s + Number(l.toAmount) * (l.toUsd as number), 0);
      notional = grossOut.gt(0) ? usdOut * Number(outputAmount.div(grossOut)) : null;
    }
  }
  if (notional !== null && shape !== "cyclic" && legs.some((l) => l.fromToken === inputToken && l.fromUsd !== null)) {
    // For non-cyclic swaps, scale to the net input (handles partial refunds in routes).
    const grossIn = legs.filter((l) => l.fromToken === inputToken).reduce((s, l) => s.plus(l.fromAmount), new Big(0));
    if (grossIn.gt(0)) notional = notional * Number(inputAmount.div(grossIn));
  }

  return {
    txHash,
    slot: Math.min(...legs.map((l) => l.slot)),
    timestamp: Math.min(...legs.map((l) => l.timestamp)),
    legs,
    shape,
    inputToken,
    outputToken,
    inputAmount: inputAmount.toString(),
    outputAmount: outputAmount.toString(),
    notionalUsd: notional,
  };
}

/**
 * Bot heuristics (labels only, never used to drop data): very high swap
 * frequency or a high share of cyclic (arbitrage-like) swaps.
 */
export function detectBot(swaps: Swap[]): { likely: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (swaps.length >= 20) {
    const newest = swaps[0].timestamp;
    const oldest = swaps[swaps.length - 1].timestamp;
    const hours = Math.max((newest - oldest) / 3600, 1 / 60);
    const perDay = (swaps.length / hours) * 24;
    if (perDay > 500) reasons.push(`~${Math.round(perDay).toLocaleString("en-US")} swaps/day`);
  }
  if (swaps.length >= 10) {
    const cyclic = swaps.filter((s) => s.shape === "cyclic").length / swaps.length;
    if (cyclic >= 0.4) reasons.push(`${Math.round(cyclic * 100)}% of swaps are cyclic (arbitrage-like)`);
  }
  return { likely: reasons.length > 0, reasons };
}
