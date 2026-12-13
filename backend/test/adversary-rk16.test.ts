import { afterEach, describe, expect, it, vi } from "vitest";
import { scanPage, verify } from "../src/collectors/discovery";

afterEach(() => vi.unstubAllGlobals());
const URL_ = "https://hack.example.org/solana";
const stub = (html: string) =>
  vi.stubGlobal("fetch", async (u: string) =>
    u.endsWith("/robots.txt") ? new Response("", { status: 404 }) : u === URL_ ? new Response(html) : new Response("nf", { status: 404 }));
const NOW = new Date("2026-12-11T00:00:00Z");

describe("adversary rk16", () => {
  it("M1: a prize is stored only when the page shows it in that case; a hidden copy in the head must not vouch for a different case in the visible text", async () => {
    // The visible text says "5,000 usdc"; only a <meta> attribute (not visible text) has "5,000 USDC".
    stub(`<html><head><title>Solana Hackathon Page</title><meta name="description" content="Prize pool 5,000 USDC"></head>` +
      `<body><p>Solana hackathon. Prize: 5,000 usdc. Submissions close December 20, 2026.</p></body></html>`);
    const e = await verify({ title: "x", url: URL_, kind: "hackathon", deadline: "2026-12-20T23:59:00Z", deadlineQuote: "Submissions close December 20", prize: "5,000 USDC" }, NOW, new Map());
    expect(e).toBeDefined();
    expect(e!.evidence.prizeText).not.toBe("5,000 USDC");
  });

  it("M2: a numeric character reference without its semicolon decodes as a browser does (&#65 is A)", () => {
    const t = scanPage(`<html><head><title>Solana &#65 Hackathon &#x42 Prize</title></head><body>solana</body></html>`).title;
    expect(t).toBe("Solana A Hackathon B Prize");
  });

  it("M3: the title runs to the real </title>; </titlex> is text in a browser", () => {
    const t = scanPage(`<html><head><title>Solana Hackathon </titlex> Prize</title></head><body>solana</body></html>`).title;
    expect(t).toBe("Solana Hackathon </titlex> Prize");
  });
});
