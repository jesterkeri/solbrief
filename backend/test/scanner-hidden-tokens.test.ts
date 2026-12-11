import { describe, expect, it } from "vitest";
import { pageText, pageTitle, quoteNamesDate } from "../src/collectors/discovery";

// Constructed inputs. Each planted phrase is hidden in a browser.
const page = (body: string) => `<html><head><title>Real Title</title></head><body><p>Solana</p>${body}<p>after</p></body></html>`;

describe("hidden content is skipped by tokens, not by searching for the close tag", () => {
  it("'/>' does not close an HTML element: <div hidden/> hides what follows until </div>", () => {
    const t = pageText(page("<div hidden/>planted one</div>"));
    expect(t).not.toContain("planted");
    expect(t).toContain("after");
  });
  it("'/>' does close an element inside svg", () => {
    expect(pageText(page("<svg><g hidden/><text>drawn</text></svg>"))).toContain("drawn");
  });
  it("nested same-name elements and a close tag inside a nested attribute keep the outer one hidden", () => {
    const t = pageText(page('<span hidden><span title="</span>">x</span>planted two</span>'));
    expect(t).not.toContain("planted");
    expect(t).toContain("after");
  });
  it("a <title> inside hidden content is not the page title", () => {
    expect(pageTitle('<html><head><template><title>Fake One</title></template><title>Real One</title></head></html>')).toBe("Real One");
  });
  it("<xmp> shows entities as written, so &#68;ecember is not December", () => {
    expect(pageText(page("<xmp>&#68;ecember 20</xmp>"))).not.toContain("december 20");
  });
  it("<textarea> decodes entities", () => {
    expect(pageText(page("<textarea>closes December&nbsp;20</textarea>"))).toContain("closes december 20");
  });
  it("text after a hidden element with a never-recurring name stays visible", () => {
    expect(pageText(page("<x-a hidden>gone</x-a><p>December 20</p>"))).toContain("december 20");
  });
});

describe("dates", () => {
  it("quoteNamesDate still accepts a year-less quote (the year bound lives in verify)", () => {
    expect(quoteNamesDate("Submissions close December 20", "2027-12-20T00:00:00Z")).toBe(true);
  });
});
