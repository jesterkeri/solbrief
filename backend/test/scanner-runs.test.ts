import { describe, expect, it } from "vitest";
import { pageText, scanPage } from "../src/collectors/discovery";
import { cpuMs } from "./cpu";

// The scanner consumes runs of plain text and ordinary tags in one regex match, and caps special
// tokens (comments, raw-text elements, hidden-looking tags). A differential fuzz against the previous
// one-token-per-tag scanner (200,000 random tag-soup pages, identical output) found the two edge
// cases pinned below.
describe("scanner plain runs and special-token cap", () => {
  it("a page dense with special tags stays near the 10 ms CPU budget", () => {
    const html = "<i style=x>a</i>".repeat(65536);
    expect(cpuMs(() => pageText(html))).toBeLessThan(10);
  });

  it("past the special-token cap the visible text ends (fail closed)", () => {
    const html = "<i style=x>a</i>".repeat(2500) + "<p>apply by december 20</p>";
    expect(pageText(html)).not.toContain("december 20");
    expect(pageText("<i style=x>a</i>".repeat(10) + "<p>apply by december 20</p>")).toContain("december 20");
  });

  it("an unterminated tag before plain text still ends the visible text", () => {
    expect(pageText("before <a < b after")).toBe("before ");
  });

  it("a made-up tag starting with 'body' does not start the body", () => {
    expect(scanPage("<bodyx><title>Real title</title>").title).toBe("Real title");
  });
});
