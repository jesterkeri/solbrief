// Event ids go into a devnet memo (solbrief:v1:<id>:<status>) and a deep link, so they must match
// /^[A-Za-z0-9_-]{1,64}$/. Format: <prefix>_<first 32 hex of SHA-256 over the natural key>.
export const EVENT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export type IdPrefix = "pm" | "lw" | "bt" | "jb" | "sdk";

export async function eventId(prefix: IdPrefix, ...keyParts: (string | number)[]): Promise<string> {
  const data = new TextEncoder().encode(keyParts.join("|"));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  let hex = "";
  for (const b of digest) hex += b.toString(16).padStart(2, "0");
  return `${prefix}_${hex.slice(0, 32)}`;
}
