import { cgGet } from "../coingecko";
import { NETWORK, STARTER_TOKENS, type StarterToken } from "../config";
import { eventId } from "../id";
import { insertEvents } from "../store";
import type { Env, Event } from "../types";

// Endpoint: GET /onchain/networks/{network}/pools/{pool_address}/liquidity_events
//   params used: kind=remove, per_page=50 (1..50)
// Plan: Analyst and above (Analyst, Lite, Pro, Enterprise). Solana only, DEXes PumpSwap and
// Meteora DAMM v2 (others return 400). History from May 2026.
// Docs: https://docs.coingecko.com/reference/pool-liquidity-events-contract-address.md
// Response fields used: attributes.tx_hash, block_timestamp, kind, volume_in_usd.

export async function parseLiquidity(json: unknown, token: StarterToken): Promise<Event[]> {
  const data = (json as { data?: unknown })?.data;
  if (!Array.isArray(data)) throw new Error("unexpected liquidity response");
  const out: Event[] = [];
  for (const row of data) {
    const a = (row as { attributes?: Record<string, unknown> })?.attributes;
    if (!a || a.kind !== "remove" || typeof a.tx_hash !== "string" || typeof a.block_timestamp !== "string") continue;
    const ts = new Date(a.block_timestamp);
    const usd = Number(a.volume_in_usd);
    if (Number.isNaN(ts.getTime()) || !Number.isFinite(usd)) continue;
    out.push({
      id: await eventId("lw", token.pool, a.tx_hash),
      type: "liquidity_withdrawal",
      observedAt: ts.toISOString(),
      subject: { token: token.symbol, pool: token.pool },
      evidence: { source: "coingecko", txSignature: a.tx_hash, amountUsd: usd, url: `https://solscan.io/tx/${a.tx_hash}` },
    });
  }
  return out;
}

export async function collectLiquidity(env: Env): Promise<number> {
  let inserted = 0, failures = 0;
  for (const t of STARTER_TOKENS) {
    try {
      const json = await cgGet(env, `/onchain/networks/${NETWORK}/pools/${t.pool}/liquidity_events`, { kind: "remove", per_page: "50" });
      inserted += await insertEvents(env, await parseLiquidity(json, t));
    } catch (e) {
      if ((e as Error).message?.includes("COINGECKO_API_KEY")) throw e;
      failures++;
      console.error(`[collector:liquidity] ${t.symbol} failed: ${(e as Error).message}`);
    }
  }
  if (failures === STARTER_TOKENS.length) throw new Error("all pools failed");
  return inserted;
}
