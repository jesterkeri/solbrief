import { afterEach, describe, expect, it, vi } from "vitest";
import { scanPage, verify } from "../src/collectors/discovery";

afterEach(() => vi.unstubAllGlobals());
const NOW = new Date("2026-12-11T00:00:00Z");
const cand = { title: "x", url: "https://hack.example.org/solana", kind: "hackathon" as const, deadline: "2026-12-20T23:59:00Z", deadlineQuote: "Submissions close December 20, 2026" };
const planted = "Solana hackathon. Submissions close December 20, 2026";

async function stored(html: string) {
  vi.stubGlobal("fetch", async (u: string) => u.endsWith("/robots.txt") ? new Response("", { status: 404 }) : new Response(html));
  return verify(cand, NOW, new Map());
}

describe("adversary r20: text a browser does not show", () => {
  // HTML spec, tree construction "in frameset": a non-whitespace character token is a parse error and is
  // ignored, so a browser shows only the frames, never this text.
  const fs = `<html><head><title>Real Title</title></head><frameset cols="50%,50%"><frame src="a.html">${planted}<frame src="b.html"></frameset></html>`;
  it("A1 text inside <frameset> is not visible", () => {
    expect(scanPage(fs).text).not.toContain("december 20");
  });
  it("A2 end to end", async () => {
    expect(await stored(fs)).toBeUndefined();
  });
});
