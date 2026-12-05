/**
 * Public sample wallets shown on the landing page. Labels describe observed
 * behaviour only — never claim who owns an address.
 */
export interface SampleWallet {
  address: string;
  label: string;
  note?: string;
}

export const SAMPLE_WALLETS: SampleWallet[] = [
  { address: "4XBqViD1XYF1qHrErrsXBzDrCapvP9fEFX4LPjXZi9YU", label: "High-frequency", note: "Likely a bot" },
  { address: "CQwT1byuHgjKnL6vzmuNaAywKfDBVxDmFVgsQDBWxcWt", label: "Active trader A" },
  { address: "MriyaNN8TMp6qRWjfr723PK7xgQK7yCt7Kg2v2PQu7X", label: "Active trader B" },
  { address: "AgmLJBMDCqWynYnQiPCuj9ewsNNsBJXyzoUhD9LJzN51", label: "Active trader C" },
  { address: "9nXDunV8eNvYSVys7JSBkm2hz9Q79Q3EYeko19srVeMC", label: "Active trader D" },
  { address: "HiMomvku1FajUW4mc33wudNg6vjaSVEwZhcv7DXGJmjH", label: "Active trader E" },
];
