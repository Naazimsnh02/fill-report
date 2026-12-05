import { ImageResponse } from "next/og";
import { readShareCard } from "@/lib/server/share";

export const alt = "Fill Report share card";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const usd = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default async function Image({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const c = readShareCard(token);
  const short = c ? `${c.wallet.slice(0, 4)}…${c.wallet.slice(-4)}` : "";
  const parts = c
    ? [
        ["Price impact", c.impactUsd, "#f5b44a"],
        ["Sandwiches", c.sandwichUsd, "#fb7185"],
        ["Fees", c.feesUsd, "#7dd3fc"],
        ["Tips", c.tipsUsd, "#c4b5fd"],
        ...(c.terminalUsd !== undefined ? [["Terminal fees", c.terminalUsd, "#fb923c"]] : []),
      ]
    : [];
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#0a0b0d", color: "#e8eaee", padding: 64, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 26, color: "#8b93a1" }}>
          <span style={{ color: "#e8eaee", fontWeight: 700 }}>Fill Report</span>
          {c && <span>{c.verifiedOwner ? "Verified owner" : "Sample"} · {short}</span>}
        </div>
        {c ? (
          <div style={{ display: "flex", flexDirection: "column", marginTop: 60 }}>
            <span style={{ fontSize: 30, color: "#8b93a1" }}>Hidden cost of {c.swapsAnalysed} swaps · last {c.days} days</span>
            <span style={{ fontSize: 120, fontWeight: 700, marginTop: 8 }}>{usd(c.totalUsd)}</span>
            <span style={{ fontSize: 28, color: "#8b93a1" }}>
              {c.costBpsOfVolume !== null ? `${(c.costBpsOfVolume / 100).toFixed(2)}% of ${usd(c.volumeUsd)} volume · ` : ""}± {usd(c.bandUsd)} reference uncertainty
            </span>
            <div style={{ display: "flex", gap: 40, marginTop: 56 }}>
              {parts.map(([label, v, color]) => (
                <div key={label as string} style={{ display: "flex", flexDirection: "column" }}>
                  <span style={{ fontSize: 22, color: color as string }}>{label as string}</span>
                  <span style={{ fontSize: 36, fontWeight: 600 }}>{usd(v as number)}</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <span style={{ fontSize: 48, marginTop: 120 }}>What your Solana swaps really cost</span>
        )}
        <span style={{ marginTop: "auto", fontSize: 20, color: "#6b7280" }}>Data by CoinGecko API · Solana RPC · every figure linked to on-chain evidence</span>
      </div>
    ),
    size,
  );
}
