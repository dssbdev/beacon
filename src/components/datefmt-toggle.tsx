"use client";

import { useEffect, useState } from "react";
import { IconMonth } from "@/components/icons";
import { fmtDay, fmtDDMM, todayStr } from "@/lib/dates";

/**
 * Sidebar setting: dates as smart labels (Today / Wed / 4 Jul) or numeric (13/08). Like the theme,
 * the choice is a class on <html> kept in localStorage; the layout applies it before first paint.
 */
export function DateFmtToggle() {
  // Null until mounted: the server cannot know the stored choice.
  const [ddmm, setDdmm] = useState<boolean | null>(null);
  useEffect(() => setDdmm(document.documentElement.classList.contains("ddmm")), []);

  function toggle() {
    const next = !ddmm;
    document.documentElement.classList.toggle("ddmm", next);
    try {
      localStorage.setItem("beacon-datefmt", next ? "ddmm" : "smart");
    } catch {
      // Storage can be unavailable (private mode): the choice then lasts for this page only.
    }
    setDdmm(next);
  }

  return (
    <button onClick={toggle} data-tip="Switch date format" aria-label="Switch date format" className="ui-rail-toggle">
      <IconMonth className="size-[18px] shrink-0" />
      {ddmm === null ? "Dates" : `Dates: ${ddmm ? fmtDDMM(todayStr()) : fmtDay(todayStr())}`}
    </button>
  );
}
