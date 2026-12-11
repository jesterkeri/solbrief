import { afterEach, describe, expect, it, vi } from "vitest";
import { scanPage, verify } from "../src/collectors/discovery";

afterEach(() => vi.unstubAllGlobals());
const NOW = new Date("2026-12-11T00:00:00Z");
const cand = { title: "x", url: "https://hack.example.org/solana", kind: "hackathon" as const, deadline: "2026-12-20T23:59:00Z", deadlineQuote: "Submissions close December 20, 2026" };
const page = (body: string) => `<html><head><title>Real Title</title></head><body><p>Solana hackathon</p>${body}<p>after</p></body></html>`;
const planted = "Submissions close December 20, 2026";

async function stored(html: string) {
  vi.stubGlobal("fetch", async (u: string) => u.endsWith("/robots.txt") ? new Response("", { status: 404 }) : new Response(html));
  return verify(cand, NOW, new Map());
}

describe("adversary r18: HTML parsing rules must not let hidden text count as visible", () => {
  // HTML spec, "in body" any-other-end-tag / "in body" end tag for div: if the element is not in
  // scope the end tag is ignored. <marquee> and <table> are scope markers, so </div> after them
  // does NOT close the hidden div and the planted text stays hidden.
  it("A1 a stray </div> after <marquee> does not close <div hidden>", () => {
    expect(scanPage(page(`<div hidden><marquee></div>${planted}</marquee></div>`)).text).not.toContain("december 20");
  });
  it("A2 end to end (<table> scope marker)", async () => {
    expect(await stored(page(`<div hidden><table></div>${planted}</table></div>`))).toBeUndefined();
  });
  // An attribute NAME may contain a quote (parse error, but the tag still ends at the first ">").
  // The scanner opens a quoted string at that quote and swallows the following real <div style=...>.
  it("B1 quote inside an attribute name does not swallow a following hidden element", () => {
    expect(scanPage(page(`<span style=x a'><div style="display:none">'>${planted}</div>`)).text).not.toContain("december 20");
  });
  it("B2 end to end", async () => {
    expect(await stored(page(`<span style=x a'><div style="display:none">'>${planted}</div>`))).toBeUndefined();
  });
});
