// Small text and number formatting helpers. Pure, safe to import from client components.

/** "1 task" / "3 tasks": a count with its noun. `many` covers irregular plurals and whole phrases ("entry", "entries"). */
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** Cuts text to at most `max` characters; a cut text ends in "…". */
export const clip = (text: string, max = 48): string => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** "a", "a and b", "a, b and c". */
export const joinAnd = (items: string[]): string => (items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** First letter in upper case, the rest untouched. */
export const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** The first word of a person's name. */
export const firstName = (name: string): string => name.split(" ")[0];

/** Rounds to one decimal (hours). */
export const round1 = (n: number): number => Math.round(n * 10) / 10;

/** Host of a URL without "www."; the text itself when it is not a URL or has no host (mailto:). */
export function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, "") || url;
  } catch {
    return url;
  }
}
