/**
 * Display formatting. Pure and deterministic (no locale/timezone dependence)
 * so server-rendered HTML always matches the client during hydration.
 */

const MINUS = "−";
const LAMPORTS_PER_SOL = 1_000_000_000;

const grouped = (n: number, digits: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Significant-figure formatting for tiny magnitudes: 0.004213 → "0.0042". */
function smallDecimal(abs: number, sig = 2): string {
  const s = abs.toPrecision(sig);
  return s.includes("e") ? abs.toFixed(Math.min(12, Math.ceil(-Math.log10(abs)) + sig - 1)) : s;
}

/** Unsigned USD magnitude string, without the sign. */
function usdMagnitude(abs: number, compact: boolean): string {
  if (abs === 0) return "$0.00";
  if (abs < 0.01) return `$${smallDecimal(abs)}`;
  if (compact && abs >= 1_000_000) return `$${grouped(abs / 1_000_000, 2)}M`;
  if (compact && abs >= 10_000) return `$${grouped(abs / 1_000, 1)}k`;
  return `$${grouped(abs, abs >= 1000 || (compact && abs >= 100) ? 0 : 2)}`;
}

/** $1,234 · $12.34 · $0.0042 · −$3.10. `compact` drops cents from $100 and turns large values into $12.3k / $1.20M. */
export function usd(n: number | null | undefined, opts: { compact?: boolean } = {}): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const m = usdMagnitude(Math.abs(n), opts.compact ?? false);
  return n < 0 ? `${MINUS}${m}` : m;
}

/** Always-signed USD: +$1.20 / −$0.40 / $0.00. */
export function signedUsd(n: number | null | undefined, opts: { compact?: boolean } = {}): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  if (n === 0) return "$0.00";
  return `${n > 0 ? "+" : MINUS}${usdMagnitude(Math.abs(n), opts.compact ?? false)}`;
}

/** Basis points with sensible precision: 0.42 · 12.3 · 145. */
export function bpsNumber(n: number): string {
  const abs = Math.abs(n);
  const s = abs >= 100 ? grouped(abs, 0) : abs >= 10 ? abs.toFixed(1) : abs.toFixed(2);
  return n < 0 && Number(s.replace(/,/g, "")) !== 0 ? `${MINUS}${s}` : s;
}

export function bps(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return `${bpsNumber(n)} bps`;
}

/** bps → percent string: 125 → "1.25%". */
export function pctFromBps(n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const s = (Math.abs(n) / 100).toFixed(digits);
  return `${n < 0 ? MINUS : ""}${s}%`;
}

/** Plain ratio → percent: 0.973 → "97.3%". */
export function pct(ratio: number | null | undefined, digits = 1): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return "—";
  return `${(ratio * 100).toFixed(digits)}%`;
}

export function integer(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return Math.round(n).toLocaleString("en-US");
}

/**
 * Token amount from an exact decimal string. Display-only (goes through Number):
 * keeps ~6 significant figures and groups thousands.
 */
export function amount(s: string | null | undefined, sig = 6): string {
  if (s === null || s === undefined || s === "") return "—";
  const n = Number(s);
  if (!Number.isFinite(n)) return s;
  const abs = Math.abs(n);
  const sign = n < 0 ? MINUS : "";
  if (abs === 0) return "0";
  if (abs < 1) return sign + smallDecimal(abs, Math.min(sig, 4));
  if (abs >= 1e12) return sign + abs.toExponential(3);
  const intDigits = Math.floor(Math.log10(abs)) + 1;
  const frac = Math.max(0, Math.min(6, sig - intDigits));
  return sign + abs.toLocaleString("en-US", { maximumFractionDigits: frac });
}

/** Raw integer token amount (base units) → decimal display, given decimals. */
export function rawAmount(raw: string, decimals: number | null): string {
  if (decimals === null) return `${raw} (raw)`;
  return amount(String(Number(raw) / 10 ** decimals));
}

export function lamportsToSol(lamports: number): number {
  return lamports / LAMPORTS_PER_SOL;
}

/** 5000 → "0.000005 SOL". */
export function sol(lamports: number | null | undefined): string {
  if (lamports === null || lamports === undefined || !Number.isFinite(lamports)) return "—";
  if (lamports === 0) return "0 SOL";
  const v = Math.abs(lamportsToSol(lamports));
  const s = v >= 1 ? v.toLocaleString("en-US", { maximumFractionDigits: 4 }) : v.toFixed(9).replace(/0+$/, "");
  return `${lamports < 0 ? MINUS : ""}${s} SOL`;
}

export function signedLamports(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return `${n > 0 ? "+" : n < 0 ? MINUS : ""}${Math.abs(n).toLocaleString("en-US")}`;
}

export function shortAddress(a: string, n = 4): string {
  return a.length > 2 * n + 1 ? `${a.slice(0, n)}…${a.slice(-n)}` : a;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Unix seconds → "2026-12-05 14:03:22 UTC". */
export function utc(sec: number): string {
  const d = new Date(sec * 1000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC`;
}

/** Unix seconds → "14:03:22" (UTC). */
export function utcTime(sec: number): string {
  const d = new Date(sec * 1000);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

/** Unix seconds → "Dec 5" (UTC). */
export function utcDay(sec: number): string {
  const d = new Date(sec * 1000);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

/** "3m ago" given both timestamps in unix seconds. */
export function relativeTime(sec: number, nowSec: number): string {
  const d = Math.max(0, nowSec - sec);
  if (d < 45) return "just now";
  if (d < 3600) return `${Math.round(d / 60)}m ago`;
  if (d < 86_400) return `${Math.round(d / 3600)}h ago`;
  return `${Math.round(d / 86_400)}d ago`;
}

/** Duration in seconds → "3.2 days" / "5 h" / "12 min". */
export function duration(sec: number): string {
  if (sec >= 86_400) {
    const days = sec / 86_400;
    return `${days >= 10 ? Math.round(days) : days.toFixed(1).replace(/\.0$/, "")} day${days === 1 ? "" : "s"}`;
  }
  if (sec >= 3600) return `${Math.round(sec / 3600)} h`;
  return `${Math.max(1, Math.round(sec / 60))} min`;
}

/** Exchange rate (decimal string) with enough significant digits to compare two rates. */
export function rate(s: string | null | undefined): string {
  return amount(s, 8);
}
