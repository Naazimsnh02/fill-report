import { z } from "zod";

/**
 * Zod schemas for the CoinGecko onchain (GeckoTerminal) responses we rely on.
 * Shapes verified against live responses on 5 Dec 2026. Numbers arrive as
 * decimal strings; we keep them as strings and parse with big.js in core code.
 */

const decimalString = z.string().regex(/^-?\d+(\.\d+)?(e-?\d+)?$/i, "expected decimal string");

export const tradeAttributesSchema = z.object({
  block_number: z.number().int(),
  block_timestamp: z.string(),
  tx_hash: z.string(),
  tx_from_address: z.string(),
  kind: z.enum(["buy", "sell"]),
  from_token_address: z.string(),
  to_token_address: z.string(),
  from_token_amount: decimalString,
  to_token_amount: decimalString,
  price_from_in_usd: decimalString.nullable().optional(),
  price_to_in_usd: decimalString.nullable().optional(),
  volume_in_usd: decimalString.nullable().optional(),
  is_anomalous: z.boolean().optional().default(false),
  // present on wallet trades, absent on pool trades
  pool_address: z.string().optional(),
  pool_dex: z.string().optional(),
});

export const tradeSchema = z.object({
  id: z.string(),
  type: z.literal("trade"),
  attributes: tradeAttributesSchema,
});

export const tradesPageSchema = z.object({
  data: z.array(tradeSchema),
  meta: z.object({ next_cursor: z.string().nullable().optional() }).optional(),
});

export type CgTrade = z.infer<typeof tradeSchema>;

export const ohlcvSchema = z.object({
  data: z.object({
    attributes: z.object({
      ohlcv_list: z.array(z.tuple([z.number(), z.number(), z.number(), z.number(), z.number(), z.number()])),
    }),
  }),
  meta: z
    .object({
      base: z.object({ address: z.string(), symbol: z.string().optional() }).partial().optional(),
      quote: z.object({ address: z.string(), symbol: z.string().optional() }).partial().optional(),
    })
    .optional(),
});

const relId = z.object({ data: z.object({ id: z.string() }).nullable().optional() }).optional();

export const poolSchema = z.object({
  id: z.string(),
  attributes: z.object({
    address: z.string(),
    name: z.string(),
    pool_created_at: z.string().nullable().optional(),
    reserve_in_usd: decimalString.nullable().optional(),
    base_token_price_usd: decimalString.nullable().optional(),
    quote_token_price_usd: decimalString.nullable().optional(),
    volume_usd: z.object({ h24: decimalString.nullable().optional() }).partial().optional(),
  }),
  relationships: z
    .object({
      base_token: relId,
      quote_token: relId,
      dex: relId,
    })
    .partial()
    .optional(),
});

export const poolsPageSchema = z.object({ data: z.array(poolSchema) });
export type CgPool = z.infer<typeof poolSchema>;

export const tokenSchema = z.object({
  id: z.string(),
  attributes: z.object({
    address: z.string(),
    name: z.string().nullable().optional(),
    symbol: z.string().nullable().optional(),
    decimals: z.number().nullable().optional(),
    image_url: z.string().nullable().optional(),
    coingecko_coin_id: z.string().nullable().optional(),
  }),
});

export const tokensMultiSchema = z.object({ data: z.array(tokenSchema) });
export type CgToken = z.infer<typeof tokenSchema>;
