import { cgGet, UpstreamError } from "../coingecko";
import { NETWORK, STARTER_TOKENS, type StarterToken } from "../config";
import { eventId } from "../id";
import { PartialRunError } from "../runner";
import { insertEvents } from "../store";
import type { Env, Event } from "../types";
import { isoOrUndefined, isSolanaSignature, numberOrUndefined } from "../values";

// Endpoint: GET /onchain/networks/{network}/pools/{pool_address}/liquidity_events
//   params used: kind=remove, per_page=50 (1..50)
// Plan: Analyst and above (Analyst, Lite, Pro, Enterprise). Solana only, DEXes PumpSwap and
// Meteora DAMM v2 (others return 400). History from May 2026.
// Docs: https://docs.coingecko.com/reference/pool-liquidity-events-contract-address.md
// Response fields used: attributes.tx_hash, block_timestamp, kind, volume_in_usd.

const PER_PAGE = 50;

// JSON with object keys sorted at every level: the same value gives the same text whatever its key order.
// Nesting deeper than MAX_DEPTH gives undefined (the row cannot be identified), never a stack overflow that
// would lose the whole response (adversary rk44c).
const MAX_DEPTH = 32;
// At most MAX_NODES array items and object keys in all, counted before any sort, so a row as wide as the
// response cap costs no more than a real one (about a dozen attributes); wider is undefined like deeper
// (adversary rk52c).
const MAX_NODES = 512;
function canonical(v: unknown, depth = 0, budget = { left: MAX_NODES }): string | undefined {
  if (depth > MAX_DEPTH) return undefined;
  if (Array.isArray(v)) {
    if ((budget.left -= v.length) < 0) return undefined;
    const parts: string[] = [];
    for (const x of v) {
      const c = canonical(x, depth + 1, budget);
      if (c === undefined) return undefined;
      parts.push(c);
    }
    return `[${parts.join(",")}]`;
  }
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    const keys = Object.keys(o);
    if ((budget.left -= keys.length) < 0) return undefined;
    const parts: string[] = [];
    for (const k of keys.sort()) {
      const c = canonical(o[k], depth + 1, budget);
      if (c === undefined) return undefined;
      parts.push(`${JSON.stringify(k)}:${c}`);
    }
    return `{${parts.join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}

export async function parseLiquidity(json: unknown, token: StarterToken): Promise<Event[]> {
  const all = (json as { data?: unknown })?.data;
  if (!Array.isArray(all)) throw new Error("unexpected liquidity response");
  // At most the PER_PAGE rows asked for are read, so an answer with thousands of rows costs no more CPU
  // than a full page (adversary rk48c).
  const data = all.slice(0, PER_PAGE);
  // One transaction can hold several remove events (the row id carries the event's index in it). They
  // are one withdrawal: one event per transaction, its amount the sum of its rows, so no amount is lost
  // and the result never depends on row order (adversary rk36). A row repeated under the same row id
  // counts once. Stated limit: a transaction whose rows straddle the 50-row page is summed from the rows
  // seen when its event is first stored.
  const byTx = new Map<string, { observedAt: string; rows: Map<string, number>; times: Map<string, string> }>();
  // A transaction with any remove row whose time or amount cannot be read has no known total: it is
  // not stored, rather than stored as the sum of its other rows (adversary rk37).
  const unknown = new Set<string>();
  for (const row of data) {
    const a = (row as { attributes?: Record<string, unknown> })?.attributes;
    if (!a || a.kind !== "remove" || !isSolanaSignature(a.tx_hash)) continue;
    const observedAt = isoOrUndefined(a.block_timestamp);
    const usd = numberOrUndefined(a.volume_in_usd);
    // A withdrawal without a real timestamp or USD amount is not stored (never defaulted to now or 0).
    if (!observedAt || usd === undefined || usd < 0) {
      unknown.add(a.tx_hash);
      continue;
    }
    // A row without a string id is identified by its attributes in a fixed key order, so a copy whose
    // properties come in another order is the same row (Codex ranker r7 F3).
    // One nested too deeply to identify makes only its own transaction unknown (adversary rk44c).
    const rowId = typeof (row as { id?: unknown }).id === "string" ? (row as { id: string }).id : canonical(a);
    if (rowId === undefined) {
      unknown.add(a.tx_hash);
      continue;
    }
    const tx = byTx.get(a.tx_hash);
    if (!tx) {
      byTx.set(a.tx_hash, { observedAt, rows: new Map([[rowId, usd]]), times: new Map([[rowId, observedAt]]) });
    } else if (!tx.rows.has(rowId)) {
      tx.rows.set(rowId, usd);
      tx.times.set(rowId, observedAt);
      if (observedAt < tx.observedAt) tx.observedAt = observedAt;
    } else if (tx.rows.get(rowId) !== usd || tx.times.get(rowId) !== observedAt) {
      // The same row id with another amount or time: which is right is unknown (adversary rk38).
      unknown.add(a.tx_hash);
    }
  }
  const out: Event[] = [];
  const byKey = ([x]: [string, unknown], [y]: [string, unknown]) => (x < y ? -1 : x > y ? 1 : 0);
  for (const [hash, tx] of [...byTx].sort(byKey)) {
    if (unknown.has(hash)) continue;
    // Summed in row-id order, so the stored amount is the same whatever order the rows came in. A sum
    // past the number range is not a real amount and is not stored (adversary rk37).
    const usd = [...tx.rows].sort(byKey).reduce((n, [, v]) => n + v, 0);
    if (!Number.isFinite(usd)) continue;
    out.push({
      id: await eventId("lw", token.pool, hash),
      type: "liquidity_withdrawal",
      observedAt: tx.observedAt,
      subject: { token: token.symbol, pool: token.pool },
      evidence: { source: "coingecko", txSignature: hash, amountUsd: usd, url: `https://solscan.io/tx/${hash}` },
    });
  }
  return out;
}

export async function collectLiquidity(env: Env): Promise<number> {
  let inserted = 0, failures = 0;
  const failed: string[] = [];
  for (const t of STARTER_TOKENS) {
    try {
      const json = await cgGet(env, `/onchain/networks/${NETWORK}/pools/${t.pool}/liquidity_events`, { kind: "remove", per_page: String(PER_PAGE) });
      const events = await parseLiquidity(json, t);
      const rows = (json as { data?: unknown[] })?.data?.length ?? 0;
      // We ask for kind=remove, so rows that all fail parsing mean the response shape changed.
      if (rows > 0 && events.length === 0) throw new Error("no usable liquidity rows");
      inserted += await insertEvents(env, events);
      // A withdrawal already stored keeps its id (insert-or-ignore), but its amount may have been summed
      // from fewer of the transaction's rows (an earlier build stored one row's amount; a page can hold
      // only some rows). A larger sum from this run's rows replaces it, a smaller one never does: every
      // sum is over rows of that one transaction, so the amount only moves toward the true total
      // (adversary rk43). A stored amount that is not a number is left alone.
      if (events.length) {
        const raise = env.DB.prepare(
          `UPDATE events SET evidence = ?2 WHERE id = ?1 AND type = 'liquidity_withdrawal' AND json_valid(evidence)
             AND json_type(evidence, '$.amountUsd') IN ('integer', 'real') AND json_extract(evidence, '$.amountUsd') < ?3`,
        );
        await env.DB.batch(events.map((e) => raise.bind(e.id, JSON.stringify(e.evidence), e.evidence.amountUsd ?? 0)));
      }
    } catch (e) {
      if ((e as Error).message?.includes("COINGECKO_API_KEY")) throw e;
      failures++;
      failed.push(`${t.symbol}: ${e instanceof UpstreamError ? e.message : "internal error"}`);
      console.error(`[collector:liquidity] ${t.symbol} failed: ${(e as Error).message}`);
    }
  }
  if (failures === STARTER_TOKENS.length) throw new Error("all pools failed");
  // Some pools failed: recorded as a partial run with what was stored (adversary rk49 suspicion).
  if (failures) throw new PartialRunError(inserted, `liquidity partly failed (${inserted} stored): ${failed.join("; ")}`);
  return inserted;
}
