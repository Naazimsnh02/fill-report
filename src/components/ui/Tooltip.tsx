"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "./cn";

interface Position {
  left: number;
  top: number;
  below: boolean;
}

const MAX_WIDTH = 288;
const GAP = 8;

/**
 * Accessible tooltip: opens on hover and keyboard focus, closes on Esc/blur.
 * Rendered in a fixed-position portal so it is never clipped by scroll containers.
 * The trigger is focusable by default; pass `focusable={false}` when wrapping an
 * element that is already focusable (a button or link).
 */
export function Tooltip({
  content,
  children,
  focusable = true,
  className,
}: {
  content: ReactNode;
  children: ReactNode;
  focusable?: boolean;
  className?: string;
}) {
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<Position | null>(null);

  const show = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const half = Math.min(MAX_WIDTH, window.innerWidth - 16) / 2;
    const left = Math.min(window.innerWidth - half - 8, Math.max(half + 8, r.left + r.width / 2));
    const below = r.top < 96;
    setPos({ left, top: below ? r.bottom + GAP : r.top - GAP, below });
  }, []);
  const hide = useCallback(() => setPos(null), []);

  useEffect(() => {
    if (!pos) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && hide();
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", hide, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", hide, true);
    };
  }, [pos, hide]);

  // Close when the route is hidden by Activity.
  useLayoutEffect(() => hide, [hide]);

  return (
    <span
      ref={ref}
      tabIndex={focusable ? 0 : undefined}
      aria-describedby={pos ? id : undefined}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      className={cn("inline-flex cursor-help rounded-sm", className)}
    >
      {children}
      {pos &&
        createPortal(
          <span
            id={id}
            role="tooltip"
            style={{ left: pos.left, top: pos.top, maxWidth: MAX_WIDTH }}
            className={cn(
              "pointer-events-none fixed z-[70] w-max -translate-x-1/2 animate-fade-in rounded-lg border border-line-strong bg-raised px-3 py-2 text-left text-xs font-normal leading-relaxed text-fg shadow-xl shadow-black/40",
              pos.below ? "" : "-translate-y-full",
            )}
          >
            {content}
          </span>,
          document.body,
        )}
    </span>
  );
}
