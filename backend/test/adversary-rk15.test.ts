import { afterEach, describe, expect, it, vi } from "vitest";
import { scanPage, verify } from "../src/collectors/discovery";

afterEach(() => vi.unstubAllGlobals());
const URL_ = "https://hack.example.org/solana";
const page = (body: string, title = "Plain Page") => `<html><head><title>${title}</title></head><body>${body}</body></html>`;
const stub = (html: string) =>
  vi.stubGlobal("fetch", async (u: string) =>
    u.endsWith("/robots.txt") ? new Response("", { status: 404 }) : u === URL_ ? new Response(html) : new Response("nf", { status: 404 }));

describe("adversary rk15", () => {
  it("L1: a stored deadline quote never ends inside a number of the page (December 2031 is not December 20)", async () => {
    stub(page("<p>Solana hackathon. Submissions close in December 2031, details follow.</p>"));
    const e = await verify({ title: "x", url: URL_, kind: "hackathon", deadline: "2026-12-20T23:59:00Z", deadlineQuote: "Submissions close in December 20" }, new Date("2026-12-11T00:00:00Z"), new Map());
    // Either the event is refused, or its quote is a whole phrase of the page; never "...December 20" cut out of "2031".
    expect(e === undefined || !/December 20$/.test(e.evidence.deadlineQuote ?? "")).toBe(true);
  });

  it("L2: every numeric character reference decodes as a browser does, however many digits (&#99999999; is U+FFFD)", () => {
    const t = scanPage(`<html><head><title>Ab&#99999999;Cd &#x11000000; Solana</title></head><body>solana</body></html>`).title;
    expect(t).toBe("Ab�Cd � Solana");
  });

  it("L3: a first title of under 3 characters yields no title, counted as characters people see (two emoji)", () => {
    const html = `<html><head><title>\u{1F600}\u{1F600}</title></head><body>solana</body></html>`;
    expect(scanPage(html).title).toBeUndefined();
  });
});
