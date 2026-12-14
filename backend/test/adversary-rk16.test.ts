import { afterEach, describe, expect, it, vi } from "vitest";
import { scanPage, verify } from "../src/collectors/discovery";

afterEach(() => vi.unstubAllGlobals());
const URL_ = "https://hack.example.org/solana";
const stub = (html: string) =>
  vi.stubGlobal("fetch", async (u: string) =>
    u.endsWith("/robots.txt") ? new Response("", { status: 404 }) : u === URL_ ? new Response(html) : new Response("nf", { status: 404 }));
const NOW = new Date("2026-12-11T00:00:00Z");

describe("adversary rk16", () => {

  it("M2: a numeric character reference without its semicolon decodes as a browser does (&#65 is A)", () => {
    const t = scanPage(`<html><head><title>Solana &#65 Hackathon &#x42 Prize</title></head><body>solana</body></html>`).title;
    expect(t).toBe("Solana A Hackathon B Prize");
  });

  it("M3: the title runs to the real </title>; </titlex> is text in a browser", () => {
    const t = scanPage(`<html><head><title>Solana Hackathon </titlex> Prize</title></head><body>solana</body></html>`).title;
    expect(t).toBe("Solana Hackathon </titlex> Prize");
  });
});
