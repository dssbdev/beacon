"use client";

import { useEffect, useState } from "react";
import { IconMoon, IconSun } from "@/components/icons";

/** Sidebar setting: light or dark theme. A class on <html> kept in localStorage; the layout applies it before first paint. */
export function ThemeToggle() {
  // Null until mounted: the server cannot know the stored choice.
  const [dark, setDark] = useState<boolean | null>(null);
  useEffect(() => setDark(document.documentElement.classList.contains("dark")), []);

  function toggle() {
    const next = !dark;
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("beacon-theme", next ? "dark" : "light");
    } catch {
      // Storage can be unavailable (private mode): the choice then lasts for this page only.
    }
    setDark(next);
  }

  const Icon = dark ? IconSun : IconMoon;
  return (
    <button onClick={toggle} data-tip="Toggle theme" aria-label="Toggle theme" className="ui-rail-toggle">
      <Icon className="size-[18px] shrink-0" />
      {dark ? "Light" : "Night"}
    </button>
  );
}
