// Upstream values are stored only when they are real. These helpers return undefined instead of
// inventing a value (0, now, "") when the upstream field is missing or malformed.

// ISO string for a date-like upstream value, or undefined if it is missing or not a real date.
export function isoOrUndefined(value: unknown): string | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  if (typeof value === "string" && value.trim() === "") return undefined;
  const d = new Date(value);
  const t = d.getTime();
  // toISOString throws outside +-8.64e15 ms; also reject anything before 2000 or 10+ years ahead.
  if (!Number.isFinite(t) || t < Date.UTC(2000, 0, 1) || t > Date.now() + 10 * 365 * 86400_000) return undefined;
  return d.toISOString();
}

// Finite number from a number or a non-empty numeric string. null, "", booleans, NaN -> undefined.
export function numberOrUndefined(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string" || value.trim() === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

// Solana transaction signatures are base58, 64 bytes (87 or 88 chars). Anything else is rejected.
export const SOLANA_SIGNATURE_RE = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;
