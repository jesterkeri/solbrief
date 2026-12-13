import { afterEach, describe, expect, it, vi } from "vitest";
import { scanPage, verify } from "../src/collectors/discovery";

afterEach(() => vi.unstubAllGlobals());
const URL_ = "https://hack.example.org/solana";
const stub = (html: string) =>
  vi.stubGlobal("fetch", async (u: string) =>
    u.endsWith("/robots.txt") ? new Response("", { status: 404 }) : u === URL_ ? new Response(html) : new Response("nf", { status: 404 }));
const NOW = new Date("2026-12-11T00:00:00Z");
const page = (body: string) => `<html><head><title>Solana Hackathon Page</title></head><body>${body}</body></html>`;

describe("adversary rk25", () => {
  // Spec: "no title when that first one has under 3 characters as people see them" and "only non-space
  // characters count toward a title's 3". Zero width spaces are invisible spaces: people see no characters.
  it("T1: a title made of three zero width spaces is no title", () => {
    expect(scanPage("<html><head><title>&#x200B;&#x200B;&#x200B;</title></head><body>x</body></html>").title).toBeUndefined();
  });
  it("T2: a title of two letters and one zero width space is no title", () => {
    expect(scanPage("<html><head><title>A&#8203;B</title></head><body>x</body></html>").title).toBeUndefined();
  });

});
