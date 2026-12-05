"use client";

import { relativeTime, utc, utcDay, utcTime } from "@/lib/ui/format";
import { Tooltip } from "./Tooltip";
import { useNow } from "./useNow";

/** "3h ago" with the exact UTC timestamp in a tooltip. Before mount it shows the UTC date/time. */
/** Pass `focusable={false}` when rendered inside another interactive element. */
export function RelativeTime({ sec, className, focusable = true }: { sec: number; className?: string; focusable?: boolean }) {
  const now = useNow();
  return (
    <Tooltip content={utc(sec)} className={className} focusable={focusable}>
      <time dateTime={new Date(sec * 1000).toISOString()} className="num">
        {now === null ? `${utcDay(sec)} ${utcTime(sec).slice(0, 5)}` : relativeTime(sec, now)}
      </time>
    </Tooltip>
  );
}
