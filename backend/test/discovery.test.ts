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
    expect(quoteNamesDate("Submissions close December 20, 2026", "2026-12-20T23:59:00Z")).toBe(true);
    expect(quoteNamesDate("Deadline: 20 Dec", "2026-12-21T07:59:00Z")).toBe(true);
    expect(quoteNamesDate("deadline 2026-12-20", "2026-12-20T00:00:00Z")).toBe(true);
    expect(quoteNamesDate("Submissions close December 2, 2026", "2026-12-20T23:59:00Z")).toBe(false);
    expect(quoteNamesDate("Submissions close soon", "2026-12-20T23:59:00Z")).toBe(false);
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
  it("the label must be the page's own word, and a prize is kept only if the page states it", async () => {
    const body = page("<p>Solana hackathon. Prize pool: $50,000 USDC. Submissions close December 20, 2026</p>");
    stubWeb({ "https://hack.example.org/solana": { status: 200, body } });
    expect(await verify({ ...cand, kind: "bounty" }, NOW, new Map())).toBeUndefined();
    const kept = await verify({ ...cand, prize: "$50,000 USDC" }, NOW, new Map());
    expect(kept?.evidence.prizeText).toBe("$50,000 USDC");
    const dropped = await verify({ ...cand, prize: "$1,000,000" }, NOW, new Map());
    expect(dropped).toBeDefined();
    expect(dropped?.evidence.prizeText).toBeUndefined();
  });
  it("a page without its own <title> is not stored (the model's title is never shown)", async () => {
    stubWeb({ "https://hack.example.org/solana": { status: 200, body: "<p>Solana. Submissions close December 20, 2026</p>" } });
    expect(await verify(cand, NOW, new Map())).toBeUndefined();
  });
  it("a robots.txt that times out or errors (5xx) means do not fetch", async () => {
    stubWeb({ "https://hack.example.org/robots.txt": { status: 503, body: "" }, "https://hack.example.org/solana": { status: 200, body: page("Solana. Submissions close December 20, 2026") } });
    expect(await verify(cand, NOW, new Map())).toBeUndefined();
  });
  it("without the key the run is recorded as failed, naming the secret, and nothing is fetched", async () => {
    const fetchSpy = vi.fn(); vi.stubGlobal("fetch", fetchSpy);
    const writes: unknown[][] = [];
    const db = { prepare: () => ({ bind: (...a: unknown[]) => ({ run: async () => { writes.push(a); return {}; } }) }) };
    const env = { DB: db } as unknown as Env;
    await runCollector(env, "discovery", () => collectDiscovery(env));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(writes[0]?.[2]).toBe(0);
    expect(writes[0]?.[4]).toBe("missing OPENROUTER_API_KEY");
  });
  it("the key never appears in a stored row or a log line", async () => {
    const KEY = "SENTINEL_OR_KEY_123";
    const logs: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...a) => { logs.push(a.join(" ")); });
    vi.spyOn(console, "error").mockImplementation((...a) => { logs.push(a.join(" ")); });
    vi.stubGlobal("fetch", async (u: string, init?: RequestInit) => {
      if (u.startsWith("https://openrouter.ai/")) {
        expect(String((init?.headers as Record<string, string>).authorization)).toBe(`Bearer ${KEY}`);
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ items: [cand] }) } }] }));
      }
      if (u === "https://hack.example.org/solana") return new Response(page("Solana hackathon. Submissions close December 20, 2026"));
      return new Response("", { status: 404 });
    });
    const stored: unknown[][] = [];
    const db = {
      prepare: (sql: string) => ({ bind: (...a: unknown[]) => ({ sql, a, all: async () => ({ results: [] }), run: async () => ({}) }) }),
      batch: async (st: { sql: string; a: unknown[] }[]) => st.map((x) => { stored.push(x.a); return { meta: { changes: 1 } }; }),
    };
    const env = { DB: db, OPENROUTER_API_KEY: KEY } as unknown as Env;
    expect(await collectDiscovery(env)).toBe(1);
    expect(JSON.stringify(stored)).not.toContain(KEY);
    expect(logs.join("\n")).not.toContain(KEY);
    vi.restoreAllMocks();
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
