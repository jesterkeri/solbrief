import { afterEach, describe, expect, it, vi } from "vitest";
import { pageText, robotsAllows, verify } from "../src/collectors/discovery";

afterEach(() => vi.unstubAllGlobals());
const NOW = new Date("2026-12-11T00:00:00Z");
const URL_ = "https://hack.example.org/solana";
const quote = "Submissions close December 20, 2026";
const base = { title: "x", url: URL_, kind: "hackathon" as const, deadline: "2026-12-20T23:59:00Z", deadlineQuote: quote };

function stubWeb(html: string, robots = "") {
  vi.stubGlobal("fetch", async (u: string) =>
    u.endsWith("/robots.txt") ? new Response(robots, { status: robots ? 200 : 404 }) : u === URL_ ? new Response(html) : new Response("nf", { status: 404 }));
}
const wrap = (title: string, body: string) => `<html><head>${title}</head><body>${body}</body></html>`;

describe("adversary r8: discovery", () => {
  it("the stored title is the page's own <title>, not a <title> inside a comment or script", async () => {
    stubWeb(wrap(`<!-- <title>FAKE Win 1M Solana</title> --><title>Real Page</title>`, `<p>Solana hackathon. ${quote}</p>`));
    const e = await verify(base, NOW, new Map());
    expect(e?.evidence.title).toBe("Real Page");
  });

  it("text in non-rendered markup (template, hidden, display:none) is not visible text", async () => {
    for (const hidden of [
      `<template>Solana hackathon. ${quote}</template>`,
      `<div hidden>Solana hackathon. ${quote}</div>`,
      `<div style="display:none">Solana hackathon. ${quote}</div>`,
    ]) {
      stubWeb(wrap(`<title>Plain Page</title>`, `<p>Nothing here.</p>${hidden}`));
      expect(await verify(base, NOW, new Map()), hidden).toBeUndefined();
    }
  });

  it("a prize is kept only if the page states it verbatim, not as a substring of another figure", async () => {
    stubWeb(wrap(`<title>Plain Page</title>`, `<p>Solana hackathon. ${quote}. Prize pool $50,000 USDC.</p>`));
    const e = await verify({ ...base, prize: "$5" }, NOW, new Map());
    expect(e).toBeDefined();
    expect(e?.evidence.prizeText).toBeUndefined();
  });

  it("robots: a Disallow rule longer than 256 chars still applies", () => {
    const long = "/" + "a".repeat(300);
    expect(robotsAllows(`User-agent: *\nDisallow: ${long}`, long)).toBe(false);
  });

  it("robots: a non-ASCII Disallow matches the percent-encoded path the Worker requests (RFC 9309 2.2.2)", () => {
    const path = new URL("https://h.example.org/café/x").pathname;
    expect(robotsAllows("User-agent: *\nDisallow: /café/", path)).toBe(false);
  });

  it("pageText of a hostile 1 MB page stays near the 10 ms CPU budget", () => {
    const html = "<b>a</b>".repeat(131072);
    const t0 = performance.now();
    pageText(html);
    expect(performance.now() - t0).toBeLessThan(10);
  });
});
