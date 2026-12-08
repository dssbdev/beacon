type ClassValue = string | number | null | false | undefined;

/** Joins class names, skipping falsy ones. It does not resolve conflicts between utilities: never pass two that set the same property. */
export function cn(...inputs: ClassValue[]): string {
  return inputs.filter(Boolean).join(" ");
}

/** Range of a Postgres `integer` column (int4): every id and order column in the schema. */
export const INT4_MIN = -2_147_483_648;
export const INT4_MAX = 2_147_483_647;

const asNumber = (raw: unknown) => (typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN);

/** An id from outside (route segment, ?task=, a form field, a server-action argument) as a database
    id: a positive integer that fits a Postgres `integer` column, else null. Postgres rejects 1.5, 1e10
    or NaN as an integer parameter (the whole page or action would error), so callers treat null as
    "not found" and never send it. Anything that is not a number or a numeric string is null too. */
export function toId(raw: unknown): number | null {
  const n = asNumber(raw);
  return Number.isInteger(n) && n > 0 && n <= INT4_MAX ? n : null;
}

/** A value for a Postgres `integer` column that is not an id (an order): an integer in int4 range, else null. */
export function toInt(raw: unknown): number | null {
  const n = asNumber(raw);
  return Number.isInteger(n) && n >= INT4_MIN && n <= INT4_MAX ? n : null;
}

/** True for a number Postgres accepts as an `integer` parameter. */
export const isInt4 = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= INT4_MIN && n <= INT4_MAX;

/**
 * Removes U+0000 from every string in a value (recursing into arrays and plain objects). Postgres
 * `text` cannot hold NUL: a write or a search carrying one fails the whole call with error 22021.
 */
export function stripNul<T>(v: T): T {
  if (typeof v === "string") return (v.includes("\u0000") ? v.replace(/\u0000/g, "") : v) as T;
  if (Array.isArray(v)) return v.map(stripNul) as T;
  if (v !== null && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype) {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, stripNul(x)])) as T;
  }
  return v;
}
