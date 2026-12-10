// Upstream values are stored only when they are real. These helpers return undefined instead of
// inventing a value (0, now, "") when the upstream field is missing or malformed.

// ISO string for a date-like upstream value, or undefined if it is missing or not a real date.
// Strings must start with an ISO date (YYYY-MM-DD); numbers are unix milliseconds.
// `observed` timestamps (when something happened) may not be in the future (5 min clock skew);
// `deadline` timestamps may be up to 2 years ahead. Nothing before 2000 is accepted.
export function isoOrUndefined(value: unknown, kind: "observed" | "deadline" = "observed"): string | undefined {
  if (typeof value === "string") {
    if (!/^\d{4}-\d{2}-\d{2}/.test(value.trim())) return undefined;
  } else if (typeof value !== "number") return undefined;
  const d = new Date(typeof value === "string" ? value.trim() : value);
  const t = d.getTime();
  const max = Date.now() + (kind === "observed" ? 5 * 60_000 : 2 * 365 * 86400_000);
  if (!Number.isFinite(t) || t < Date.UTC(2000, 0, 1) || t > max) return undefined;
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
