import { buildBrief, loadBriefEvents, parseBriefQuery, REPLAY_EVENTS, REPLAY_NOW } from "./brief";
import { loadRelease, RELEASE_ID, releaseEvent } from "./release";
import { EVENT_TYPES } from "./config";
import { loadDiscover } from "./discover";
import { lastAlertFailed, parseChange, parseRegistration, parseToken, readJson, register, sending, unregister } from "./devices";
import { handleProxy } from "./proxy";
import { rowToEvent } from "./store";
import { ensureTicker } from "./ticker";
export { Ticker } from "./ticker";
import type { Env } from "./types";

const J = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...extra } });

const MAX_LIMIT = 100, DEFAULT_LIMIT = 50;
// DELETE /devices waits up to 8 s for an alert being sent; the app gives a request 15 s.
const SEND_WAITS = 16, SEND_WAIT_MS = 500;

export function parseEventsQuery(q: URLSearchParams): { since?: string; type?: string; limit: number; after?: number } | null {
  for (const k of q.keys()) if (!["since", "type", "limit", "after"].includes(k) || q.getAll(k).length > 1) return null;
  const out: { since?: string; type?: string; limit: number; after?: number } = { limit: DEFAULT_LIMIT };
  const after = q.get("after");
  if (after !== null) {
    if (!/^\d{1,15}$/.test(after)) return null;
    out.after = Number(after);
  }
  const since = q.get("since");
  if (since !== null) {
    if (since.length > 40 || !/^\d{4}-\d{2}-\d{2}/.test(since)) return null;
    const d = new Date(since);
    if (Number.isNaN(d.getTime())) return null;
    out.since = d.toISOString();
    // Offsets can push a valid input past year 9999 (+010000-...), which would sort before every row.
    if (!/^\d{4}-/.test(out.since)) return null;
  }
  const type = q.get("type");
  if (type !== null) {
    if (!(EVENT_TYPES as readonly string[]).includes(type)) return null;
    out.type = type;
  }
  const limit = q.get("limit");
  if (limit !== null) {
    if (!/^\d{1,3}$/.test(limit)) return null;
    const n = Number(limit);
    if (n < 1 || n > MAX_LIMIT) return null;
    out.limit = n;
  }
  return out;
}

export default {
  async fetch(req: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    // Every request other than /health (which waits for it) re-arms the collector ticker in the background if
    // its alarm chain was ever broken, including requests answered 405 (adversary ticker).
    if (req.method !== "GET" || url.pathname !== "/health") ctx?.waitUntil(ensureTicker(env));
    if (url.pathname === "/devices") {
      if (req.method !== "POST" && req.method !== "DELETE") return J({ error: "method not allowed" }, 405, { allow: "POST, DELETE" });
      try {
        const body = await readJson(req);
        const change = parseChange(req.headers.get("x-change"));
        if (req.method === "DELETE") {
          const token = body && typeof body === "object" && !Array.isArray(body) && Object.keys(body).length === 1 ? parseToken((body as { token?: unknown }).token) : null;
          if (!token) return J({ error: "bad request" }, 400);
          const late = await unregister(env, token, new Date(), change);
          if (late) return J({ error: "late", ...late }, 409);
          // An alert being sent right now is waited for; 202 means removed, but that alert may still go out.
          for (let i = 0; await sending(env, token, new Date()); i++) {
            if (i === SEND_WAITS) return J({ sending: true }, 202);
            await new Promise((r) => setTimeout(r, SEND_WAIT_MS));
          }
          return J({ ok: true });
        }
        const r = parseRegistration(body);
        if (!r) return J({ error: "bad request" }, 400);
        const done = await register(env, r, new Date(), change);
        if (done === "full") return J({ error: done }, 503);
        if (done !== "registered") return J({ error: "late", ...done }, 409);
        return J({ ok: true, lastAlertFailed: await lastAlertFailed(env, r.token, new Date()) });
      } catch (e) {
        console.error("[devices] failed:", (e as Error)?.name);
        return J({ error: "internal error" }, 500);
      }
    }
    if (req.method !== "GET") return J({ error: "method not allowed" }, 405, { allow: "GET" });
    try {
      if (url.pathname === "/health") {
        await env.DB.prepare("SELECT 1").first();
        // /health also arms the collector ticker and reports when it next runs (null: not reachable).
        return J({ ok: true, time: new Date().toISOString(), coingeckoKeyConfigured: !!env.COINGECKO_API_KEY, nextCollectorRun: await ensureTicker(env) });
      }
      // One stored event, whether or not a brief still shows it: an alert names it (Codex alerts r2 F6).
      if (url.pathname === "/events" && url.searchParams.has("id")) {
        const id = url.searchParams.get("id")!;
        if ([...url.searchParams].length > 1 || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return J({ error: "bad request" }, 400);
        // A release id (rel_...) names only a release, never a stored event, and no event id starts that way
        // (src/id.ts prefixes), so neither can shadow the other.
        if (RELEASE_ID.test(id)) {
          const rel = await loadRelease(env, id);
          return rel ? J({ event: releaseEvent(rel), now: new Date().toISOString() }) : J({ error: "not found" }, 404);
        }
        const row = await env.DB.prepare("SELECT * FROM events WHERE id = ?1").bind(id).first();
        return row ? J({ event: rowToEvent(row), now: new Date().toISOString() }) : J({ error: "not found" }, 404);
      }
      if (url.pathname === "/events") {
        const p = parseEventsQuery(url.searchParams);
        if (!p) return J({ error: "bad request" }, 400);
        const where: string[] = [], args: unknown[] = [];
        // since = stored at or after (created_at), so a poller never misses an event with an older original time.
        if (p.since) { where.push("created_at >= ?"); args.push(p.since); }
        if (p.type) { where.push("type = ?"); args.push(p.type); }
        // Polling: `after` = the largest `seq` already seen. seq is SQLite's rowid, assigned in commit
        // order by D1's single writer, so rows never appear behind a cursor and paging never sticks.
        if (p.after !== undefined) { where.push("rowid > ?"); args.push(p.after); }
        const order = p.after !== undefined ? "rowid ASC" : "observed_at DESC, id";
        const sql = `SELECT rowid AS seq, * FROM events ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY ${order} LIMIT ?`;
        const rows = await env.DB.prepare(sql).bind(...args, p.limit).all();
        return J({ events: rows.results.map(rowToEvent), count: rows.results.length }, 200, { "cache-control": "public, max-age=30" });
      }
      if (url.pathname === "/brief") {
        const q = parseBriefQuery(url.searchParams);
        if (!q) return J({ error: "bad request" }, 400);
        if (q.replay) return J(buildBrief(q.profile, REPLAY_EVENTS, new Date(REPLAY_NOW), true));
        const now = new Date();
        return J(buildBrief(q.profile, await loadBriefEvents(env, now, [...q.profile.followedTokens, ...Object.keys(q.profile.holdings)]), now, false), 200, { "cache-control": "private, max-age=30" });
      }
      if (url.pathname === "/discover") {
        if ([...url.searchParams].length) return J({ error: "bad request" }, 400);
        return J(await loadDiscover(env, new Date()), 200, { "cache-control": "public, max-age=30" });
      }
      const m = /^\/coingecko\/([a-z]+)$/.exec(url.pathname);
      // Awaited, so a D1 failure inside it gets the JSON 500 below too (Codex token r1, 16).
      if (m) return await handleProxy(env, m[1]!, url);
      return J({ error: "not found" }, 404);
    } catch (e) {
      console.error("[fetch] failed:", (e as Error)?.name);
      return J({ error: "internal error" }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
