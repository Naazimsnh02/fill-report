import { NextResponse } from "next/server";
import { z } from "zod";
import { isSolanaAddress } from "@/lib/core/address";
import { buildSwap, getQuote, routeLabels } from "@/lib/jupiter/client";
import { errorResponse, tooMany } from "@/lib/server/errors";
import { clientIp, rateLimit } from "@/lib/server/ratelimit";
import { RpcError } from "@/lib/solana/rpc";
import {
  findAta,
  fromUi,
  getMintInfo,
  getWalletBalances,
  simulateSwap,
  SimulationInputError,
  toUi,
  WSOL_MINT,
} from "@/lib/solana/simulate";

export const maxDuration = 60;

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
/** Never simulate more than this share of the holding. */
const MAX_SHARE_NUM = BigInt(1);
const MAX_SHARE_DEN = BigInt(2);
/** Below this SOL balance we don't suggest a SOL→USDC fallback (fees + possible token-account rent). */
const MIN_SOL_FOR_SUGGESTION = BigInt(10_000_000); // 0.01 SOL
const SUGGESTED_SOL_LAMPORTS = BigInt(10_000_000); // 0.01 SOL

const address = z.string().refine(isSolanaAddress, "must be a Solana address");
const bodySchema = z
  .object({
    wallet: address,
    inputMint: address,
    outputMint: address,
    amountUi: z
      .string()
      .trim()
      .regex(/^\d{1,20}(\.\d{1,18})?$/, "amountUi must be a positive decimal string")
      .optional(),
    slippageBps: z.number().int().min(10).max(3000),
  })
  .refine((b) => b.inputMint !== b.outputMint, { message: "inputMint and outputMint must differ", path: ["outputMint"] });

/**
 * POST /api/fix — quote, build and SIMULATE a Jupiter swap for a wallet at a
 * chosen slippage cap. Nothing is signed or sent; the unsigned transaction is
 * returned only so the connected wallet can optionally preview it.
 */
export async function POST(req: Request) {
  if (!rateLimit(clientIp(req), "fix", 10, 10)) return tooMany();

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON.", code: "bad_request" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ");
    return NextResponse.json({ error: msg, code: "bad_request" }, { status: 400 });
  }
  const { wallet, inputMint, outputMint, amountUi, slippageBps } = parsed.data;

  try {
    const [balances, inInfo, outInfo] = await Promise.all([getWalletBalances(wallet), getMintInfo(inputMint), getMintInfo(outputMint)]);

    // The swap spends native SOL for wSOL input (wrapAndUnwrapSol) and the ATA for SPL input.
    const holdingRaw =
      inputMint === WSOL_MINT
        ? balances.lamports
        : (balances.tokens.get(inputMint)?.accounts[findAta(wallet, inputMint, inInfo.tokenProgram)] ?? BigInt(0));
    const capRaw = (holdingRaw * MAX_SHARE_NUM) / MAX_SHARE_DEN;

    if (capRaw <= BigInt(0)) {
      const canSuggest = balances.lamports >= MIN_SOL_FOR_SUGGESTION && !(inputMint === WSOL_MINT);
      const suggestLamports = canSuggest
        ? [SUGGESTED_SOL_LAMPORTS, balances.lamports / BigInt(4)].reduce((a, b) => (a < b ? a : b))
        : BigInt(0);
      return NextResponse.json({
        status: "no_balance",
        simulated: false,
        inputMint,
        message:
          "The simulation spends the input token from this wallet, and it holds none of it right now. Nothing was quoted or simulated.",
        solBalanceUi: toUi(balances.lamports, 9),
        suggestion: canSuggest
          ? { inputMint: WSOL_MINT, outputMint: USDC_MINT, inputSymbol: "SOL", outputSymbol: "USDC", amountUi: toUi(suggestLamports, 9) }
          : null,
      });
    }

    const requestedRaw = amountUi ? fromUi(amountUi, inInfo.decimals) : null;
    const amountRaw = requestedRaw && requestedRaw > BigInt(0) && requestedRaw <= capRaw ? requestedRaw : capRaw;
    const sizing = {
      requestedUi: amountUi ?? null,
      holdingUi: toUi(holdingRaw, inInfo.decimals),
      capUi: toUi(capRaw, inInfo.decimals),
      usedUi: toUi(amountRaw, inInfo.decimals),
      sizedDown: requestedRaw !== null && amountRaw !== requestedRaw,
      rule: "min(requested, 50% of current holding)",
    };

    const quote = await getQuote({ inputMint, outputMint, amount: amountRaw, slippageBps });
    const swap = await buildSwap(quote, wallet);
    const simulation = await simulateSwap(swap.swapTransaction, wallet, [inputMint, outputMint], { outputMint });

    return NextResponse.json(
      {
        status: "simulated",
        simulated: true,
        label: "SIMULATED — nothing was signed or sent",
        wallet,
        tokens: {
          input: { mint: inputMint, decimals: inInfo.decimals },
          output: { mint: outputMint, decimals: outInfo.decimals },
        },
        sizing,
        quote: {
          inAmountUi: toUi(BigInt(quote.inAmount), inInfo.decimals),
          outAmountUi: toUi(BigInt(quote.outAmount), outInfo.decimals),
          minOutUi: toUi(BigInt(quote.otherAmountThreshold), outInfo.decimals),
          // Jupiter returns a fraction ("0.0012"); we report percent (0.12).
          priceImpactPct: Number(quote.priceImpactPct) * 100,
          routeLabels: routeLabels(quote),
          slippageBps: quote.slippageBps,
          contextSlot: quote.contextSlot ?? null,
        },
        build: {
          lastValidBlockHeight: swap.lastValidBlockHeight,
          prioritizationFeeLamports: swap.prioritizationFeeLamports ?? null,
          computeUnitLimit: swap.computeUnitLimit ?? null,
        },
        simulation: { ...simulation, errRaw: simulation.errRaw ?? null },
        txBase64: swap.swapTransaction,
        simulatedAt: new Date().toISOString(),
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (err) {
    if (err instanceof SimulationInputError) {
      return NextResponse.json({ error: err.message, code: "bad_input" }, { status: 400 });
    }
    if (err instanceof RpcError) {
      return NextResponse.json({ error: `Solana RPC rejected the request: ${err.message.slice(0, 160)}`, code: "rpc", retryable: true }, { status: 502 });
    }
    return errorResponse(err);
  }
}
