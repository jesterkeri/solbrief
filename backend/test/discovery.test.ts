import { afterEach, describe, expect, it, vi } from "vitest";
import { collectDiscovery, normalizeUrl, parseCandidates, quoteNamesDate, robotsAllows, verify } from "../src/collectors/discovery";
import { sponsorOf } from "../src/collectors/superteam";
import { runCollector } from "../src/runner";
import type { Env } from "../src/types";

// Synthetic test inputs (no OpenRouter key exists yet): they exercise our checks, they are not data.
afterEach(() => vi.unstubAllGlobals());
const NOW = new Date("2026-12-11T00:00:00Z");
const page = (body: string) => `<html><head><title>Real Page Title &amp; Co</title><script>var solana="x"</script></head><body>${body}</body></html>`;
const cand = { title: "Example Solana Hack", url: "https://hack.example.org/solana", kind: "hackathon" as const, deadline: "2026-12-20T23:59:00Z", deadlineQuote: "Submissions close December 20, 2026" };

describe("discovery: nothing the agent says is trusted", () => {
  it("parses JSON, tolerating a code fence, and drops malformed items", () => {
    const reply = "```json\n" + JSON.stringify({ items: [cand, { title: 1 }, { ...cand, kind: "job" }] }) + "\n```";
    expect(parseCandidates(reply)).toHaveLength(1);
    expect(() => parseCandidates("no json here")).toThrow();
  });
  it("refuses non-https, credentials, ports, IPs and blocked hosts", () => {
    for (const u of ["http://a.org/x", "https://u:p@a.org/", "https://a.org:8443/", "https://10.0.0.1/", "https://devpost.com/x", "https://earn.superteam.fun/x", "https://x.com/a", "https://localhost/"]) expect(normalizeUrl(u)).toBeUndefined();
    expect(normalizeUrl("https://a.org/x#frag")?.toString()).toBe("https://a.org/x");
  });
  it("honours robots.txt for * (longest prefix wins, Allow wins ties)", () => {
    const r = "User-agent: *\nDisallow: /private\nAllow: /private/ok\n\nUser-agent: other\nDisallow: /";
    expect(robotsAllows(r, "/private/x")).toBe(false);
    expect(robotsAllows(r, "/private/ok/1")).toBe(true);
    expect(robotsAllows(r, "/public")).toBe(true);
    expect(robotsAllows("User-agent: *\nDisallow: /", "/anything")).toBe(false);
  });
  it("the quote must name the claimed date (±1 day for time zones)", () => {
    expect(quoteNamesDate("Submissions close December 20, 2026", "2026-12-20T23:59:00Z", new Date("2026-12-11T00:00:00Z"))).toBe(true);
    expect(quoteNamesDate("Deadline: 20 Dec", "2026-12-21T07:59:00Z", new Date("2026-12-11T00:00:00Z"))).toBe(true);
    expect(quoteNamesDate("deadline 2026-12-20", "2026-12-20T00:00:00Z", new Date("2026-12-11T00:00:00Z"))).toBe(true);
    expect(quoteNamesDate("Submissions close December 2, 2026", "2026-12-20T23:59:00Z", new Date("2026-12-11T00:00:00Z"))).toBe(false);
    expect(quoteNamesDate("Submissions close soon", "2026-12-20T23:59:00Z", new Date("2026-12-11T00:00:00Z"))).toBe(false);
  });
  function stubWeb(pages: Record<string, { status: number; body: string }>) {
    vi.stubGlobal("fetch", async (u: string) => {
      const p = pages[u];
      return p ? new Response(p.body, { status: p.status }) : new Response("nf", { status: 404 });
    });
  }
  it("stores only a page that says Solana and contains the quote", async () => {
    stubWeb({ "https://hack.example.org/solana": { status: 200, body: page("<p>Solana builders hackathon: Submissions&nbsp;close  December 20, 2026.</p>") } });
    const e = await verify(cand, NOW, new Map());
    expect(e?.evidence.source).toBe("web");
    expect(e?.evidence.title).toBe("Real Page Title & Co"); // the page's own title, not the model's
    expect(e?.evidence.url).toBe("https://hack.example.org/solana");
    expect(e?.deadline).toBe("2026-12-20T23:59:00.000Z");
    expect(e?.id).toMatch(/^op_[0-9a-f]{32}$/);
  });
  it("rejects: quote absent, Solana only inside a script, robots disallow, past deadline, page error", async () => {
    stubWeb({ "https://hack.example.org/solana": { status: 200, body: page("<p>Solana builders welcome.</p>") } });
    expect(await verify(cand, NOW, new Map())).toBeUndefined();
    stubWeb({ "https://hack.example.org/solana": { status: 200, body: page("<p>Submissions close December 20, 2026</p>") } });
    expect(await verify(cand, NOW, new Map())).toBeUndefined();
    stubWeb({ "https://hack.example.org/robots.txt": { status: 200, body: "User-agent: *\nDisallow: /" }, "https://hack.example.org/solana": { status: 200, body: page("Solana. Submissions close December 20, 2026") } });
    expect(await verify(cand, NOW, new Map())).toBeUndefined();
    expect(await verify({ ...cand, deadline: "2026-12-01T00:00:00Z", deadlineQuote: "Submissions close December 1, 2026" }, NOW, new Map())).toBeUndefined();
    stubWeb({ "https://hack.example.org/solana": { status: 500, body: "Solana Submissions close December 20, 2026" } });
    expect(await verify(cand, NOW, new Map())).toBeUndefined();
  });
  // Changed (disclosed): web finds no longer carry a prize (Joshua, 2026-12-13), so this checks that the
  // label must be the page's own word and that a page stating a prize still stores none.
  it("the label must be the page's own word, and a web find never stores a prize", async () => {
    const body = page("<p>Solana hackathon. Prize pool: $50,000 USDC. Submissions close December 20, 2026</p>");
    stubWeb({ "https://hack.example.org/solana": { status: 200, body } });
    expect(await verify({ ...cand, kind: "bounty" }, NOW, new Map())).toBeUndefined();
    const kept = await verify(cand, NOW, new Map());
    expect(kept).toBeDefined();
    expect(kept).not.toHaveProperty("evidence.prizeText");
    expect(parseCandidates(JSON.stringify({ items: [{ ...cand, prize: "$50,000 USDC" }] }))[0]).not.toHaveProperty("prize");
  });
  it("a page without its own <title> is not stored (the model's title is never shown)", async () => {
    stubWeb({ "https://hack.example.org/solana": { status: 200, body: "<p>Solana. Submissions close December 20, 2026</p>" } });
    expect(await verify(cand, NOW, new Map())).toBeUndefined();
  });
  it("a robots.txt that times out or errors (5xx) means do not fetch", async () => {
    stubWeb({ "https://hack.example.org/robots.txt": { status: 503, body: "" }, "https://hack.example.org/solana": { status: 200, body: page("Solana. Submissions close December 20, 2026") } });
    expect(await verify(cand, NOW, new Map())).toBeUndefined();
  });
  // In-memory stand-in for the D1 statements the discovery collector uses.
  function fakeDb() {
    const queue = new Map<string, { candidate: string; queued_at: string }>();
    const state = new Map<string, string>();
    const events: unknown[][] = [];
    const runs: unknown[][] = [];
    const stmt = (sql: string, args: unknown[] = []) => ({
      sql, args,
      bind: (...a: unknown[]) => stmt(sql, a),
      first: async () => {
        if (sql.includes("FROM discovery_queue")) {
          const [url, v] = [...queue.entries()].sort((x, y) => (x[1].queued_at + x[0]).localeCompare(y[1].queued_at + y[0]))[0] ?? [];
          return url ? { url, candidate: v!.candidate } : null;
        }
        if (sql.includes("FROM discovery_state")) return state.has("last_call") ? { v: state.get("last_call") } : null;
        return null;
      },
      run: async () => {
        if (sql.startsWith("DELETE FROM discovery_queue")) queue.delete(String(args[0]));
        else if (sql.startsWith("INSERT INTO discovery_state")) state.set("last_call", String(args[0]));
        else if (sql.includes("collector_runs")) runs.push(args);
        return {};
      },
      all: async () => ({ results: [] }),
    });
    const db = {
      prepare: (sql: string) => stmt(sql),
      batch: async (st: { sql: string; args: unknown[] }[]) => st.map((x) => {
        if (x.sql.includes("INTO discovery_queue")) { if (!queue.has(String(x.args[0]))) queue.set(String(x.args[0]), { candidate: String(x.args[1]), queued_at: String(x.args[2]) }); }
        else if (x.sql.includes("INTO events")) events.push(x.args);
        return { meta: { changes: 1 } };
      }),
    };
    return { db, queue, state, events, runs };
  }

  it("without the key a due call is recorded as failed, naming the secret, and nothing is fetched", async () => {
    const fetchSpy = vi.fn(); vi.stubGlobal("fetch", fetchSpy);
    const f = fakeDb();
    const env = { DB: f.db } as unknown as Env;
    await runCollector(env, "discovery", () => collectDiscovery(env));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(f.runs[0]?.[2]).toBe(0);
    expect(f.runs[0]?.[4]).toBe("missing OPENROUTER_API_KEY");
  });

  it("one OpenRouter call a day queues candidates; each later run verifies one page; the key is never stored or logged", async () => {
    // The collector reads the real clock; pinned to NOW so the page's deadline (20 Dec 2026) stays in the future
    // (the test failed from 21 Dec 2026 on, with no code change).
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    const KEY = "SENTINEL_OR_KEY_123";
    const logs: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...a) => { logs.push(a.join(" ")); });
    vi.spyOn(console, "error").mockImplementation((...a) => { logs.push(a.join(" ")); });
    let orCalls = 0;
    vi.stubGlobal("fetch", async (u: string, init?: RequestInit) => {
      if (u.startsWith("https://openrouter.ai/")) {
        orCalls++;
        expect(String((init?.headers as Record<string, string>).authorization)).toBe(`Bearer ${KEY}`);
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ items: [cand, { ...cand, url: "https://other.example.org/x?utm_source=a" }] }) } }] }));
      }
      if (u === "https://hack.example.org/solana") return new Response(page("Solana hackathon. Submissions close December 20, 2026"));
      return new Response("", { status: 404 });
    });
    const f = fakeDb();
    const env = { DB: f.db, OPENROUTER_API_KEY: KEY } as unknown as Env;
    expect(await collectDiscovery(env)).toBe(0); // the call: queues 2, verifies none
    expect(orCalls).toBe(1);
    expect([...f.queue.keys()].sort()).toEqual(["https://hack.example.org/solana", "https://other.example.org/x"]); // tracking tag stripped
    expect(await collectDiscovery(env)).toBe(1); // verifies hack.example.org: stored
    expect(await collectDiscovery(env)).toBe(0); // verifies other.example.org: 404, not stored
    expect(await collectDiscovery(env)).toBe(0); // queue empty, call not due: nothing
    expect(orCalls).toBe(1);
    expect(f.queue.size).toBe(0);
    expect(JSON.stringify(f.events)).not.toContain(KEY);
    expect(JSON.stringify([...f.queue.values()])).not.toContain(KEY);
    expect(logs.join("\n")).not.toContain(KEY);
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
});

describe("superteam sponsor (real recorded list sponsors)", () => {
  it("superteamChapter only for a verified sponsor linked to a chapter, never by name alone", async () => {
    const { readFileSync } = await import("node:fs");
    const list = JSON.parse(readFileSync(new URL("./fixtures/superteam_listings.json", import.meta.url), "utf8"));
    const flags = list.map((x: { sponsor: unknown }) => [sponsorOf(x.sponsor).sponsor, sponsorOf(x.sponsor).superteamChapter]);
    expect(flags).toContainEqual(["Superteam Vietnam", true]);
    expect(flags).toContainEqual(["Raenest", false]);
    expect(sponsorOf({ name: "Superteam Totally Real", isVerified: false, chapter: null }).superteamChapter).toBe(false);
    expect(sponsorOf({ name: "Superteam X", isVerified: false, chapter: { id: "abc" } }).superteamChapter).toBe(false);
    expect(sponsorOf(null)).toEqual({});
  });
});
