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

// HTML spec 13.2.5.72 named character reference state: "&colon;" is ":", "&semi;" is ";", "&Tab;" is a tab
// and "&NewLine;" an LF, in attribute values too. So each style below is display:none to a browser.
const styles: Record<string, string> = {
  colon: "display&colon;none",
  semi: "display:none&semi;",
  tab: "display:&Tab;none",
  newline: "display:&NewLine;none",
};
describe("adversary r21: named references in attribute values", () => {
  for (const [k, style] of Object.entries(styles)) {
    const html = `<html><head><title>Real Title</title></head><body><div style="${style}">${planted}</div></body></html>`;
    it(`A-${k} style="${style}" hides the text`, () => {
      expect(scanPage(html).text).not.toContain("december 20");
    });
    it(`B-${k} end to end`, async () => {
      expect(await stored(html)).toBeUndefined();
    });
  }
});
