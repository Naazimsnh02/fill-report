/**
 * Registry of accounts that receive transaction-landing tips (Jito and other
 * landing / SWQoS services) and, optionally, trading-terminal fees.
 *
 * Rules for this list:
 *  - An account is listed only when a public, first-party source names it.
 *    Each address below was copied from that source on 2026-12-05 and checked
 *    against the raw page text, so the summary step could not change it.
 *  - Explorer labels (Orb, Solscan) and third-party SDK constants are not
 *    enough on their own. NextBlock, 0slot and BlockRazor are left out for that
 *    reason: no first-party list was found.
 *  - Terminal-fee accounts (Photon, Axiom, BullX, GMGN, Trojan, Bloom, ...) are
 *    left EMPTY on purpose. None of these terminals publishes its fee wallets,
 *    and a wrong attribution is worse than none. A transfer to such a wallet
 *    shows up as an "other transfer out" in the SOL reconciliation instead.
 */

export type TipKind = "jito-tip" | "landing-tip" | "terminal-fee";

export interface TipAccountEntry {
  service: string;
  account: string;
  kind: TipKind;
  source: string;
}

const JITO_SOURCE =
  "https://docs.jito.wtf/lowlatencytxnsend/#gettipaccounts (checked against live getTipAccounts on mainnet.block-engine.jito.wtf, 2026-12-05)";
const HELIUS_SOURCE = "https://www.helius.dev/docs/sending-transactions/sender";
const NOZOMI_SOURCE = "https://use.temporal.xyz/nozomi/tipping-and-faq";
const BLOXROUTE_SOURCE = "https://docs.bloxroute.com/solana/trader-api/introduction/tip-and-tipping-addresses";
const ASTRALANE_SOURCE = "https://astralane.gitbook.io/docs/low-latency/endpoints-and-configs";

const group = (service: string, kind: TipKind, source: string, accounts: string[]): TipAccountEntry[] =>
  accounts.map((account) => ({ service, account, kind, source }));

export const TIP_ACCOUNTS: readonly TipAccountEntry[] = [
  ...group("Jito", "jito-tip", JITO_SOURCE, [
    "96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5",
    "HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe",
    "Cw8CFyM9FkoMi7K7Crf6HNQqf4uEMzpKw6QNghXLvLkY",
    "ADaUMid9yfUytqMBgopwjb2DTLSokTSzL1zt6iGPaS49",
    "DfXygSm4jCyNCybVYYK6DwvWqjKee8pbDmJGcLWNDXjh",
    "ADuUkR4vqLUMWXxW9gh6D6L8pMSawimctcNZ5pGwDcEt",
    "DttWaMuVvTiduZRnguLF7jNxTgiMBZ1hyAumKUiL2KRL",
    "3AVi9Tg9Uo68tJfuvoKvqKNWKkC5wPdSSdeBnizKZ6jT",
  ]),
  ...group("Helius Sender", "landing-tip", HELIUS_SOURCE, [
    "4ACfpUFoaSD9bfPdeu6DBt89gB6ENTeHBXCAi87NhDEE",
    "D2L6yPZ2FmmmTKPgzaMKdhu6EWZcTpLy1Vhx8uvZe7NZ",
    "9bnz4RShgq1hAnLnZbP8kbgBg1kEmcJBYQq3gQbmnSta",
    "5VY91ws6B2hMmBFRsXkoAAdsPHBJwRfBht4DXox3xkwn",
    "2nyhqdwKcJZR2vcqCyrYsaPVdAnFoJjiksCXJ7hfEYgD",
    "2q5pghRs6arqVjRvT5gfgWfWcHWmw1ZuCzphgd5KfWGJ",
    "wyvPkWjVZz1M8fHQnMMCDTQDbkManefNNhweYk5WkcF",
    "3KCKozbAaF75qEU33jtzozcJ29yJuaLJTy2jFdzUY8bT",
    "4vieeGHPYPG2MmyPRcYjdiDmmhN3ww7hsFNap8pVN3Ey",
    "4TQLFNWK8AovT1gFvda5jfw2oJeRMKEmw7aH6MGBJ3or",
  ]),
  ...group("Nozomi (Temporal)", "landing-tip", NOZOMI_SOURCE, [
    "TEMPaMeCRFAS9EKF53Jd6KpHxgL47uWLcpFArU1Fanq",
    "noz3jAjPiHuBPqiSPkkugaJDkJscPuRhYnSpbi8UvC4",
    "noz3str9KXfpKknefHji8L1mPgimezaiUyCHYMDv1GE",
    "noz6uoYCDijhu1V7cutCpwxNiSovEwLdRHPwmgCGDNo",
    "noz9EPNcT7WH6Sou3sr3GGjHQYVkN3DNirpbvDkv9YJ",
    "nozc5yT15LazbLTFVZzoNZCwjh3yUtW86LoUyqsBu4L",
    "nozFrhfnNGoyqwVuwPAW4aaGqempx4PU6g6D9CJMv7Z",
    "nozievPk7HyK1Rqy1MPJwVQ7qQg2QoJGyP71oeDwbsu",
    "noznbgwYnBLDHu8wcQVCEw6kDrXkPdKkydGJGNXGvL7",
    "nozNVWs5N8mgzuD3qigrCG2UoKxZttxzZ85pvAQVrbP",
    "nozpEGbwx4BcGp6pvEdAh1JoC2CQGZdU6HbNP1v2p6P",
    "nozrhjhkCr3zXT3BiT4WCodYCUFeQvcdUkM7MqhKqge",
    "nozrwQtWhEdrA6W8dkbt9gnUaMs52PdAv5byipnadq3",
    "nozUacTVWub3cL4mJmGCYjKZTnE9RbdY5AP46iQgbPJ",
    "nozWCyTPppJjRuw2fpzDhhWbW355fzosWSzrrMYB1Qk",
    "nozWNju6dY353eMkMqURqwQEoM3SFgEKC6psLCSfUne",
    "nozxNBgWohjR75vdspfxR5H9ceC7XXH99xpxhVGt3Bb",
  ]),
  ...group("bloXroute", "landing-tip", BLOXROUTE_SOURCE, [
    "3UQUKjhMKaY2S6bjcQD6yHB7utcZt5bfarRCmctpRtUd",
    "FogxVNs6Mm2w9rnGL1vkARSwJxvLE8mujTv3LK8RnUhF",
    "bLx7MvxGaKdKL7mEbpk9tC79z6MnBSJoJkuaEAPu6Nd",
    "bLx7XBqSg3LUPVf1bRgCnkJmgVZR8QEgDJBPqcRLHvp",
    "bLx8KeZxinPwy6kkUgyzMLeqb2ARNsWjADG1dhSsVba",
    "bLxADBknoNj8WAGw2W6GBYeq848Xx6ajhaymV1YvrHm",
    "bLxAc88vRBwvcUQJEgcxNfBLvHPikY4csNsUmPeWea2",
    "bLxQ88oCiTsL8Xj4YWekKi1hjrgmbE3J3FFZ2xZHR3h",
    "bLxS7NoLuynNRJ4mCnEE2YbtwJFttYsEyp2ME7rp2yt",
    "bLxW6mCov7VEbrKc3S9tcBRcfSzRnLCbNp3Dfn3SJG5",
    "bLxXSGXs4mYPTC5okZXed1qzvjNwNJ48QJ82hT2V7w7",
    "bLxYi3vojbbB7hVzVDVTdBLVPhp7GJ3ZB3BwdK5sFXi",
    "bLxhLPgBXtUpX4b1bH3HatuMGMSKT9GnwtuCGiMSAqe",
    "bLxpY1mniuFW4PgkNA4JiNxoeKHFszryi6tNgyZAiAA",
    "bLxuETxd2tgWxBALNwPzAfHhsik4BzD3nrEBCiPNZQD",
    "bLxuL2gK5FW7xfahvwLrxLyW76vcCpNsKQY2CmnE6kV",
    "bLxv4Hnub7nDJWHs8s17o9bGU65Bnx6Yqp2fqtMgHmm",
  ]),
  ...group("Astralane", "landing-tip", ASTRALANE_SOURCE, [
    "astrazznxsGUhWShqgNtAdfrzP2G83DzcWVJDxwV9bF",
    "astra4uejePWneqNaJKuFFA8oonqCE1sqF6b45kDMZm",
    "astra9xWY93QyfG6yM8zwsKsRodscjQ2uU2HKNL5prk",
    "astraRVUuTHjpwEVvNBeQEgwYx9w9CFyfxjYoobCZhL",
    "astraEJ2fEj8Xmy6KLG7B3VfbKfsHXhHrNdCQx7iGJK",
    "astraubkDw81n4LuutzSQ8uzHCv4BhPVhfvTcYv8SKC",
    "astraZW5GLFefxNPAatceHhYjfA1ciq9gvfEg2S47xk",
    "astrawVNP4xDBKT7rAdxrLYiTSTdqtUr63fSMduivXK",
    "AstrA1ejL4UeXC2SBP4cpeEmtcFPZVLxx3XGKXyCW6to",
    "AsTra79FET4aCKWspPqeSFvjJNyp96SvAnrmyAxqg5b7",
    "AstrABAu8CBTyuPXpV4eSCJ5fePEPnxN8NqBaPKQ9fHR",
    "AsTRADtvb6tTmrsqULQ9Wji9PigDMjhfEMza6zkynEvV",
    "AsTRAEoyMofR3vUPpf9k68Gsfb6ymTZttEtsAbv8Bk4d",
    "AStrAJv2RN2hKCHxwUMtqmSxgdcNZbihCwc1mCSnG83W",
    "Astran35aiQUF57XZsmkWMtNCtXGLzs8upfiqXxth2bz",
    "AStRAnpi6kFrKypragExgeRoJ1QnKH7pbSjLAKQVWUum",
    "ASTRaoF93eYt73TYvwtsv6fMWHWbGmMUZfVZPo3CRU9C",
  ]),
  // terminal-fee: intentionally empty (see header).
];

const INDEX: ReadonlyMap<string, TipAccountEntry> = new Map(TIP_ACCOUNTS.map((e) => [e.account, e]));

export function lookupTipAccount(account: string): TipAccountEntry | null {
  return INDEX.get(account) ?? null;
}
