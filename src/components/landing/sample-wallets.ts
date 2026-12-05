/**
 * Public sample wallets shown on the landing page. Labels describe observed
 * trading behaviour only and never claim who owns an address.
 *
 * Wallets with `snapshotDays` open a saved report (public/snapshots/<address>-<days>.json,
 * generated with `scripts/run-report.ts <address> <days> --snapshot`), so the demo never depends
 * on live API quotas. Every saved report has a "Run it live" link that recomputes it.
 */
export interface SampleWallet {
  address: string;
  label: string;
  note?: string;
  /** Window of the saved report; omit to always run live. */
  snapshotDays?: 7 | 30;
}

export const SAMPLE_WALLETS: SampleWallet[] = [
  { address: "CH65bUWW1SjuYC1YEQUpC6kLtRMpTq4htxR2ggB2H5UL", label: "Sandwiched trader", note: "Confirmed sandwich", snapshotDays: 30 },
  { address: "3orNiMsxa8xDMeVsnE3u5LJ9Pog2YKovdvKY9QJvueE2", label: "Memecoin trader", note: "Terminal fees", snapshotDays: 7 },
  { address: "D963aGLt59Uj7VBMwz4EK67AHPr7JCmzTnoRcD8RRYHQ", label: "Mostly clean fills", snapshotDays: 30 },
  { address: "EgPeHdpQW4wADnmaE34cUMJnPoo3qiziXeRXMypnhhYB", label: "Occasional trader", snapshotDays: 30 },
  { address: "4XBqViD1XYF1qHrErrsXBzDrCapvP9fEFX4LPjXZi9YU", label: "High-frequency", note: "Likely a bot · live" },
  { address: "6UUqXEpm42QJssxEDJy4DGsg973dcdYMmwG7LieyY9rT", label: "Active trader", note: "Live" },
];

/** Where a sample wallet opens: its saved report when there is one, otherwise a live report. */
export function sampleHref(w: SampleWallet, days: "7" | "30"): string {
  return w.snapshotDays ? `/report/${w.address}?days=${w.snapshotDays}&snapshot=1` : `/report/${w.address}?days=${days}`;
}
