"use client";

import { useEffect, useState } from "react";

/** Distance from the top of the viewport below which the tooltip opens under its target. */
const FLIP_BELOW_PX = 52;
const GAP_PX = 7;
const EDGE_MARGIN_PX = 16;

/**
 * The one tooltip of the app: any element with a data-tip attribute shows it on hover. A single
 * fixed node driven by delegated events, so marks cost nothing each, and fixed positioning lets
 * it escape containers that clip (calendar grids, cards).
 */
export function TooltipLayer() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number; below: boolean; key: number } | null>(null);

  useEffect(() => {
    let current: Element | null = null;
    const show = (el: Element) => {
      const text = el.getAttribute("data-tip");
      if (!text) return;
      const box = el.getBoundingClientRect();
      const below = box.top < FLIP_BELOW_PX;
      setTip({
        text,
        x: Math.min(Math.max(box.left + box.width / 2, EDGE_MARGIN_PX), window.innerWidth - EDGE_MARGIN_PX),
        y: below ? box.bottom + GAP_PX : box.top - GAP_PX,
        below,
        key: Date.now(),
      });
    };
    const over = (e: MouseEvent) => {
      const el = (e.target as Element).closest?.("[data-tip]") ?? null;
      if (el === current) return;
      current = el;
      if (el) show(el);
      else setTip(null);
    };
    const hide = () => {
      current = null;
      setTip(null);
    };
    document.addEventListener("mouseover", over);
    document.addEventListener("scroll", hide, true);
    document.addEventListener("click", hide, true);
    return () => {
      document.removeEventListener("mouseover", over);
      document.removeEventListener("scroll", hide, true);
      document.removeEventListener("click", hide, true);
    };
  }, []);

  if (!tip) return null;
  return (
    <div
      key={tip.key}
      className="overlay-enter pointer-events-none fixed z-[100] max-w-[280px] whitespace-pre-line rounded-[8px] bg-ink px-2 py-1 text-[12px] leading-snug text-ink-foreground shadow-pop"
      style={{ left: tip.x, top: tip.y, transform: `translate(-50%, ${tip.below ? "0" : "-100%"})` }}
    >
      {tip.text}
    </div>
  );
}
