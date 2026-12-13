import { afterEach, describe, expect, it, vi } from "vitest";
import { rank, type UserProfile } from "../src/ranker";
import { scanPage, verify } from "../src/collectors/discovery";
import { toEvent } from "../src/collectors/superteam";
import type { Event } from "../src/types";

afterEach(() => vi.unstubAllGlobals());
const NOW = new Date("2026-12-13T12:00:00Z");
const user: UserProfile = { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: ["Rust", "React"], region: "Vietnam", declaredPackages: { "@solana/kit": 2 }, pushedEventIds: [] };

describe("adversary rk14", () => {
  it("K1: a stored deadline quote is the page's own wording, not the model's casing", async () => {
    const URL_ = "https://hack.example.org/solana";
    vi.stubGlobal("fetch", async (u: string) =>
      u.endsWith("/robots.txt") ? new Response("", { status: 404 }) : u === URL_
        ? new Response(`<html><head><title>Plain Page</title></head><body><p>Solana hackathon. Submissions close December 20, 2026. Prize pool $50,000 USDC.</p></body></html>`)
        : new Response("nf", { status: 404 }));
    const e = await verify({ title: "x", url: URL_, kind: "hackathon", deadline: "2026-12-20T23:59:00Z", deadlineQuote: "SUBMISSIONS CLOSE DECEMBER 20, 2026" }, new Date("2026-12-11T00:00:00Z"), new Map());
    expect(e?.evidence.deadlineQuote).toBe("Submissions close December 20, 2026"); // tightened after rk15: no vacuous pass
  });

  it("K1b: a stored deadline quote keeps the page's apostrophe, not the model's curly one", async () => {
    const URL_ = "https://hack.example.org/solana";
    vi.stubGlobal("fetch", async (u: string) =>
      u.endsWith("/robots.txt") ? new Response("", { status: 404 }) : u === URL_
        ? new Response(`<html><head><title>Plain Page</title></head><body><p>Solana hackathon. Don't miss it: closes December 20, 2026.</p></body></html>`)
        : new Response("nf", { status: 404 }));
    const e = await verify({ title: "x", url: URL_, kind: "hackathon", deadline: "2026-12-20T23:59:00Z", deadlineQuote: "Don’t miss it: closes December 20, 2026." }, new Date("2026-12-11T00:00:00Z"), new Map());
    expect(e?.evidence.deadlineQuote).toBe("Don't miss it: closes December 20, 2026."); // tightened after rk15
  });

  it("K2: numeric references 128-159 decode as a browser does (windows-1252)", () => {
    const html = `<html><head><title>A&#150;B &#x80; Solana</title></head><body>solana</body></html>`;
    expect(scanPage(html).title).toBe("A–B € Solana");
  });

  it("K3: the title is the first <title>, even when it is short", () => {
    const html = `<html><head><title>Hi</title><title>Another Page Name</title></head><body>solana</body></html>`;
    expect(scanPage(html).title).toBeUndefined(); // tightened after rk19: the short first title means no title
  });

  it("K4: a listing whose own requirements say 'Not specified' is quoted as stored", async () => {
    const e = await toEvent({ slug: "x1", title: "T", requirements: "Not specified", region: "Global", skills: [{ skills: "Rust", subskills: [] }], publishedAt: "2026-12-13T10:00:00Z" }, "x1");
    const r = rank(user, [e], NOW);
    expect(r.reasons[e.id]!.join(" ")).toContain("Not specified");
  });
});
