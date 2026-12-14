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

});
