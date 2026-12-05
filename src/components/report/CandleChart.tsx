import { usd, utcTime } from "@/lib/ui/format";

/** [unix seconds, open, high, low, close, volume] — CoinGecko onchain OHLCV order. */
export type Candle = [number, number, number, number, number, number];

const W = 600;
const H = 200;
const PAD = { top: 12, right: 78, bottom: 22, left: 8 };

/** Price label for chart axes: keeps 4 significant figures for tiny prices. */
const priceLabel = (p: number) => (p >= 1 ? usd(p) : `$${p.toPrecision(3)}`);

/**
 * Dependency-free SVG candlestick chart. Marks the fill time with a vertical line,
 * the pre-trade reference with a dashed horizontal line, and the fill's price with a dot.
 */
export function CandleChart({
  candles,
  fillTs,
  referenceUsd,
  fillUsd,
  title = "Independent pool candles around the fill",
}: {
  candles: Candle[];
  fillTs: number;
  referenceUsd?: number;
  fillUsd?: number;
  title?: string;
}) {
  if (candles.length === 0) {
    return <p className="rounded-lg border border-line px-4 py-6 text-center text-xs text-faint">No candles available for this window.</p>;
  }

  const sorted = [...candles].sort((a, b) => a[0] - b[0]);
  const t0 = Math.min(sorted[0][0], fillTs);
  const step = sorted.length > 1 ? sorted[1][0] - sorted[0][0] : 15;
  const t1 = Math.max(sorted[sorted.length - 1][0] + step, fillTs);
  const prices = sorted.flatMap((c) => [c[2], c[3]]);
  if (referenceUsd !== undefined) prices.push(referenceUsd);
  if (fillUsd !== undefined) prices.push(fillUsd);
  let lo = Math.min(...prices);
  let hi = Math.max(...prices);
  const padY = (hi - lo || hi * 0.01 || 1) * 0.08;
  lo -= padY;
  hi += padY;

  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const x = (t: number) => PAD.left + ((t - t0) / (t1 - t0 || 1)) * innerW;
  const y = (p: number) => PAD.top + (1 - (p - lo) / (hi - lo)) * innerH;
  const slot = innerW / Math.max(1, (t1 - t0) / step);
  const bodyW = Math.max(1.5, Math.min(14, slot * 0.62));
  const ticks = [hi - padY, (hi + lo) / 2, lo + padY];
  const fx = x(fillTs);

  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title} className="h-auto w-full">
        <title>{title}</title>
        {ticks.map((p) => (
          <g key={p}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(p)} y2={y(p)} stroke="rgb(255 255 255 / 0.06)" />
            <text x={W - PAD.right + 6} y={y(p) + 3} className="fill-faint text-[10px]" style={{ fontFamily: "var(--font-mono)" }}>
              {priceLabel(p)}
            </text>
          </g>
        ))}

        {sorted.map(([t, o, h, l, c]) => {
          const up = c >= o;
          const cx = x(t + step / 2);
          const color = up ? "var(--color-improve)" : "var(--color-sandwich)";
          const top = y(Math.max(o, c));
          return (
            <g key={t}>
              <title>{`${utcTime(t)} UTC · O ${priceLabel(o)} H ${priceLabel(h)} L ${priceLabel(l)} C ${priceLabel(c)}`}</title>
              <line x1={cx} x2={cx} y1={y(h)} y2={y(l)} stroke={color} strokeWidth={1} opacity={0.8} />
              <rect x={cx - bodyW / 2} y={top} width={bodyW} height={Math.max(1, y(Math.min(o, c)) - top)} fill={color} opacity={0.85} rx={1} />
            </g>
          );
        })}

        {referenceUsd !== undefined && (
          <g>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(referenceUsd)} y2={y(referenceUsd)} stroke="var(--color-accent)" strokeDasharray="4 3" strokeWidth={1.25} />
            <text x={W - PAD.right + 6} y={y(referenceUsd) + 3} className="text-[10px]" fill="var(--color-accent)" style={{ fontFamily: "var(--font-mono)" }}>
              ref
            </text>
          </g>
        )}

        <line x1={fx} x2={fx} y1={PAD.top} y2={H - PAD.bottom} stroke="var(--color-fg)" strokeOpacity={0.55} strokeWidth={1} />
        {fillUsd !== undefined && <circle cx={fx} cy={y(fillUsd)} r={3.5} fill="var(--color-impact)" stroke="var(--color-bg)" strokeWidth={1.5} />}

        <text x={PAD.left} y={H - 6} className="fill-faint text-[10px]" style={{ fontFamily: "var(--font-mono)" }}>
          {utcTime(t0)}
        </text>
        <text x={Math.min(Math.max(fx, PAD.left + 40), W - PAD.right - 40)} y={H - 6} textAnchor="middle" className="fill-muted text-[10px]" style={{ fontFamily: "var(--font-mono)" }}>
          fill {utcTime(fillTs)}
        </text>
        <text x={W - PAD.right} y={H - 6} textAnchor="end" className="fill-faint text-[10px]" style={{ fontFamily: "var(--font-mono)" }}>
          {utcTime(t1)} UTC
        </text>
      </svg>
      <figcaption className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-faint">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-px w-3 bg-fg/60" /> fill time
        </span>
        {referenceUsd !== undefined && (
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-0 w-3 border-t border-dashed border-accent" /> pre-trade reference {priceLabel(referenceUsd)}
          </span>
        )}
        {fillUsd !== undefined && (
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-full bg-impact" /> your fill {priceLabel(fillUsd)}
          </span>
        )}
      </figcaption>
    </figure>
  );
}
