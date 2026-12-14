import { boundedJson, UpstreamError } from "./http";
import type { Env } from "./types";

// Paid (Analyst) base URL and header: https://docs.coingecko.com/docs/setting-up-your-api-key
// and the CoinGecko skill table (Paid: pro-api.coingecko.com, header x-cg-pro-api-key).
export const CG_BASE = "https://pro-api.coingecko.com/api/v3";
const MAX_BYTES = 512 * 1024;

export class MissingKeyError extends Error {
  constructor() { super("COINGECKO_API_KEY is not configured"); }
}

// The ONLY function that talks to CoinGecko. `path` must come from a builder in this file or the
// allowlist in proxy.ts, never from user input.
export async function cgGet(env: Env, path: string, params: Record<string, string>, fetchImpl?: typeof fetch): Promise<unknown> {
  if (!env.COINGECKO_API_KEY) throw new MissingKeyError();
  const qs = new URLSearchParams(params).toString();
  return boundedJson(`${CG_BASE}${path}${qs ? "?" + qs : ""}`, {
    headers: { "x-cg-pro-api-key": env.COINGECKO_API_KEY, accept: "application/json" },
    maxBytes: MAX_BYTES,
    timeoutMs: 8000,
    fetchImpl,
  });
}

export { UpstreamError };
