import { afterEach, describe, expect, it, vi } from "vitest";
import { scanPage, verify } from "../src/collectors/discovery";

afterEach(() => vi.unstubAllGlobals());

const page = (head: string, title: string) => `<html><head>${head}<title>${title}</title></head><body>solana hackathon</body></html>`;

describe("adversary rk13", () => {
  it("D1: a character that lowercases to two units earlier in the page does not shift the title slice", () => {
    const t = scanPage(page('<meta name="description" content="İİİİİİ">', "Solana Hackathon Spring")).title;
    expect(t).toBe("Solana Hackathon Spring");
  });

  it("D2: references a browser decodes (any named one, upper case, long zero padding) are decoded once", () => {
    expect(scanPage(page("", "Caf&eacute; Solana Hackathon")).title).toBe("Café Solana Hackathon");
    expect(scanPage(page("", "Q&AMP;A Solana Hackathon")).title).toBe("Q&A Solana Hackathon");
    expect(scanPage(page("", "&#00000065; Solana Hackathon")).title).toBe("A Solana Hackathon");
  });

  it("D3: a stored prize is the page's own wording, not the model's casing or spacing", async () => {
    const URL_ = "https://hack.example.org/solana";
    const quote = "Submissions close December 20, 2026";
    vi.stubGlobal("fetch", async (u: string) =>
      u.endsWith("/robots.txt") ? new Response("", { status: 404 }) : u === URL_
        ? new Response(`<html><head><title>Plain Page</title></head><body><p>Solana hackathon. ${quote}. Prize pool $50,000 USDC.</p></body></html>`)
        : new Response("nf", { status: 404 }));
    const base = { title: "x", url: URL_, kind: "hackathon" as const, deadline: "2026-12-20T23:59:00Z", deadlineQuote: quote };
    const e = await verify({ ...base, prize: "$50,000   usdc" }, new Date("2026-12-11T00:00:00Z"), new Map());
    // Tightened after rk19 (passed vacuously): the page writes "USDC", the model "usdc", so it is dropped.
    expect(e).toBeDefined();
    expect(e!.evidence.prizeText).toBeUndefined();
  });
});
