import type { Breakdown } from "@/lib/core/report";

export type CostKey = "impact" | "sandwich" | "priority" | "tips" | "base" | "terminal";

export interface CostCategory {
  key: CostKey;
  label: string;
  color: string;
  breakdownKey: keyof Breakdown;
}

/** One colour per cost component; used by the bar, legend, landing strip and drawer. */
export const COST_CATEGORIES: readonly CostCategory[] = [
  { key: "impact", label: "Price impact & in-swap fees", color: "var(--color-impact)", breakdownKey: "impactUsd" },
  { key: "sandwich", label: "Sandwich extraction", color: "var(--color-sandwich)", breakdownKey: "sandwichUsd" },
  { key: "priority", label: "Priority fees", color: "var(--color-priority)", breakdownKey: "priorityUsd" },
  { key: "tips", label: "Tips", color: "var(--color-tips)", breakdownKey: "tipsUsd" },
  { key: "base", label: "Base fees", color: "var(--color-basefee)", breakdownKey: "baseFeeUsd" },
  { key: "terminal", label: "Terminal & protocol fees", color: "var(--color-terminal)", breakdownKey: "terminalFeeUsd" },
];

export const IMPROVEMENT_COLOR = "var(--color-improve)";
