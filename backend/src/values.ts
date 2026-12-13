// Upstream values are stored only when they are real. These helpers return undefined instead of
// inventing a value (0, now, "") when the upstream field is missing or malformed.

// ISO string for a date-like upstream value, or undefined if it is missing or not a real date.
// Strings must be a whole ISO date (YYYY-MM-DD) or date and time (T or a space, HH:MM, optional seconds
// and fraction, optional Z or offset), nothing more: JS Date reads text after a date ("junk" as June,
// "12:00 PM") and moves the result (adversary rk38). Numbers are unix milliseconds.
// `observed` timestamps (when something happened) may not be in the future (5 min clock skew);
// `deadline` timestamps may be up to 2 years ahead. Nothing before 2000 is accepted.
// `ref` is the time "now" means: a caller with its own run time passes it, so one run never checks one
// value against two clocks (Codex ranker r7 F2).
export function isoOrUndefined(value: unknown, kind: "observed" | "deadline" = "observed", ref: number = Date.now()): string | undefined {
  if (typeof value === "string") {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(value.trim());
    if (!m) return undefined;
    // JS Date rolls impossible dates forward (2026-02-31 -> 2026-03-03): reject them instead.
    const [y, mo, da] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const cal = new Date(Date.UTC(y, mo - 1, da));
    if (cal.getUTCFullYear() !== y || cal.getUTCMonth() !== mo - 1 || cal.getUTCDate() !== da) return undefined;
  } else if (typeof value !== "number") return undefined;
  // A date-time with no Z or offset is read as UTC, like a date alone, never in the host's time zone
  // (adversary rk41c).
  const text = typeof value === "string" ? value.trim() : "";
  const zoneless = /T|\s/.test(text) && !/(?:Z|[+-]\d{2}:?\d{2})$/.test(text);
  const d = new Date(typeof value === "string" ? (zoneless ? `${text.replace(" ", "T")}Z` : text) : value);
  const t = d.getTime();
  const max = ref + (kind === "observed" ? 5 * 60_000 : 2 * 365 * 86400_000);
  if (!Number.isFinite(t) || t < Date.UTC(2000, 0, 1) || t > max) return undefined;
  return d.toISOString();
}

// Finite number from a number or a plain decimal string ("12", "-3.5", "1e6"). null, "", booleans, NaN,
// and hex, binary or octal strings ("0x1F4", which Number() reads as 500) -> undefined (adversary rk38).
export function numberOrUndefined(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string" || !/^\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?\s*$/.test(value)) return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

// Solana transaction signatures are 64 bytes (Ed25519). In base58 each leading zero byte is a '1', so a
// 64-byte value is 64 to 88 characters; the check is structural: at most 88 characters that decode to
// exactly 64 bytes (adversary rk39; Codex ranker r7 F4: an 86-character minimum wrongly refused values
// with leading zero bytes).
const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function isSolanaSignature(s: unknown): s is string {
  if (typeof s !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(s)) return false;
  let zeros = 0;
  while (zeros < s.length && s[zeros] === "1") zeros++;
  let n = 0n;
  for (let i = zeros; i < s.length; i++) n = n * 58n + BigInt(BASE58.indexOf(s[i]!));
  const bytes = n === 0n ? 0 : Math.ceil(n.toString(16).length / 2);
  return zeros + bytes === 64;
}

// Cuts text to at most `max` UTF-16 units (a storage bound) between characters as people see them, never
// inside a flag or emoji, and ends a cut with an ellipsis, so whoever quotes it can see it was cut
// (Codex ranker r5: the ranker cannot tell a cut title from a complete one). Used by every collector
// that cuts text a reason may quote.
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
export function cutText(t: string, max: number): string {
  if (t.length <= max) return t;
  let out = "";
  for (const { segment } of graphemes.segment(t)) {
    if (out.length + segment.length > max - 1) break;
    out += segment;
  }
  // Not even one whole character fits: nothing is stored rather than a bare ellipsis standing in for
  // the text (adversary rk18). Callers treat "" as no text.
  return out ? out + "\u2026" : "";
}
