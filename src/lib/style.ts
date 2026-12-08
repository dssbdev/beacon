// Shared colour decisions. Status colour comes only from the six tones: each is a background and
// text pair in globals.css (tone-*), tuned for the light and the dark theme.

export const TONES = ["green", "amber", "red", "blue", "violet", "gray"] as const;
/** One of the six tints (tone-*, text-tone-* and fill-tone-* classes in globals.css). */
export type Tone = (typeof TONES)[number];

/** The class that tints an element with a tone; gray when there is none (a value the maps below do not list). */
export const toneClass = (tone: Tone | undefined): string => `tone-${tone ?? "gray"}`;

export const STATUS_TONE: Record<string, Tone> = {
  todo: "gray",
  doing: "blue",
  waiting: "amber",
  review: "violet",
  done: "green",
};

/** Priority "none" has no tone: it shows no pill. */
export const PRIORITY_TONE: Record<string, Tone> = {
  high: "red",
  medium: "amber",
  low: "blue",
};

export const JOURNAL_KIND_TONE: Record<string, Tone> = {
  change: "blue",
  decision: "violet",
  incident: "red",
  info: "gray",
};

export const PROJECT_STATUS_TONE: Record<string, Tone> = {
  active: "green",
  paused: "amber",
  done: "gray",
  archived: "gray",
};

/** Tone of the mark on a revision task (a check on the part it sits in). */
export const REVISION_TONE: Tone = "violet";

// Chart data ink: hues that read on both the light and the dark surface. To-do and reference
// series render as the muted track (bg-muted), never as data ink, and a series is always named
// by a legend or a label, never by colour alone.
export const CHART = {
  doing: "#0284c7",
  waiting: "#d97706",
  review: "#7c3aed",
  done: "#059669",
  danger: "#dc2626", // overdue, chase due
  event: "#d97706",
  preparation: "#0284c7",
  created: "#0284c7", // drawn hatched or outlined next to the solid `done`
} as const;

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/** True for an identity colour too dark to read on the dark theme (#171717). */
function isNearBlack(color: string): boolean {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 48;
}

/**
 * Soft translucent background from a #rrggbb project colour (calendar chips, bars, tiles).
 * A near-black colour softens through the foreground token instead, so it shows in both themes.
 * Undefined for anything that is not a #rrggbb hex.
 */
export function softColor(color: string | null | undefined): string | undefined {
  if (!color || !HEX_COLOR.test(color)) return undefined;
  return isNearBlack(color) ? "color-mix(in srgb, var(--foreground) 13%, transparent)" : color + "26";
}

/**
 * A project or person colour used as data ink (meter fills, bars, dots). A near-black colour inks
 * through the foreground token: near-black in light, near-white in dark. Anything that is not a
 * #rrggbb hex passes through untouched, so the result can be passed in again.
 */
export function projectInk(color: string | null | undefined): string | undefined {
  if (!color) return undefined;
  if (!HEX_COLOR.test(color)) return color;
  return isNearBlack(color) ? "color-mix(in srgb, var(--foreground) 72%, transparent)" : color;
}
