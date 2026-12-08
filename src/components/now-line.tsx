"use client";

import { useEffect, useState } from "react";

const TICK_MS = 60_000;

/**
 * The current-time line of the week grid, placed inside today's column. It renders nothing until
 * mounted (the server and the browser could disagree on the minute), then moves every minute.
 * Hidden outside the visible hours.
 */
export function NowLine({ startHour, hourHeight, endHour }: { startHour: number; hourHeight: number; endHour: number }) {
  const [minutes, setMinutes] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => {
      const now = new Date();
      setMinutes(now.getHours() * 60 + now.getMinutes());
    };
    tick();
    const timer = setInterval(tick, TICK_MS);
    return () => clearInterval(timer);
  }, []);

  if (minutes === null || minutes < startHour * 60 || minutes > endHour * 60) return null;
  const top = ((minutes - startHour * 60) / 60) * hourHeight;

  return (
    <div className="pointer-events-none absolute inset-x-0 z-20" style={{ top }}>
      <div className="relative -translate-y-1/2">
        <div className="h-[1.5px] bg-[var(--tone-red-fg)]" />
        <div className="absolute left-0 top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--tone-red-fg)]" />
      </div>
    </div>
  );
}
