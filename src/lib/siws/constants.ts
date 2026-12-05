/** Shared (client + server) SIWS constants. */
export const SIWS_STATEMENT =
  "Sign in to Fill Report to prove you own this wallet. This is free: it is a message signature, not a transaction, and it cannot move funds.";
export const SIWS_VERSION = "1";
export const SIWS_CHAIN_ID = "mainnet";

export interface SiwsChallenge {
  nonce: string;
  issuedAt: string;
  domain: string;
  uri: string;
  statement: string;
  version: string;
  chainId: string;
}
