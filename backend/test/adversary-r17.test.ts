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

describe("adversary r17: text a browser hides must not count as visible", () => {
  it("A1 <textarea hidden> (display:none in a browser) is not visible text", () => {
    expect(scanPage(page(`<textarea hidden>${planted}</textarea>`)).text).not.toContain("december 20");
  });
  it("A2 <textarea style='display:none'> is not visible text", () => {
    expect(scanPage(page(`<textarea style="display:none">${planted}</textarea>`)).text).not.toContain("december 20");
  });
  it("A3 <xmp hidden> is not visible text", () => {
    expect(scanPage(page(`<xmp hidden>${planted}</xmp>`)).text).not.toContain("december 20");
  });
  it("A4 end to end: a planted quote in a hidden textarea is not stored", async () => {
    expect(await stored(page(`<textarea hidden>${planted}</textarea>`))).toBeUndefined();
  });
  it("B1 numeric character reference without ';' in an attribute is decoded by browsers: style='display:&#110one' hides", () => {
    expect(scanPage(page(`<div style="display:&#110one">${planted}</div>`)).text).not.toContain("december 20");
  });
  it("B2 end to end: planted quote under style='display:&#110one' is not stored", async () => {
    expect(await stored(page(`<div style="display:&#110one">${planted}</div>`))).toBeUndefined();
  });
});
