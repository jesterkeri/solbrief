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
  it("svg content is hidden (fail closed), and a self-closing <svg/> inside it does not hide the rest of the page", () => {
    const t = pageText(page("<svg><text>drawn</text><svg/><g/></svg><p>shown</p>"));
    expect(t).not.toContain("drawn");
    expect(t).toContain("shown");
  });
  it("a top-level <svg/> is empty, so the text after it stays visible", () => {
    expect(pageText(page("<svg/><p>shown</p>"))).toContain("shown");
  });
  it("text after <plaintext> is literal, so a <title> there is not the page title", () => {
    expect(pageTitle("<html><head><plaintext><title>Fake Title</title></head></html>")).toBeUndefined();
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

describe("robots product token", () => {
  it("a user-agent line with a version still names our group", async () => {
    const { robotsAllows } = await import("../src/collectors/discovery");
    expect(robotsAllows("User-agent: *\nAllow: /\n\nUser-agent: SolBriefBot/1.0\nDisallow: /", "/x")).toBe(false);
  });
});

describe("optional end tags inside hidden content", () => {
  it("a hidden list with omitted </li> still ends at </ul>, so the content after it is visible", () => {
    expect(pageText(page("<ul hidden><li>a<li>b</ul><p>December 20 deadline</p>"))).toContain("december 20 deadline");
  });
  it("an omitted </p> inside a hidden div still ends at </div>", () => {
    expect(pageText(page("<div hidden><p>a<p>b</div><p>December 20 deadline</p>"))).toContain("december 20 deadline");
  });
  it("an open <p> blocks the end tag of a non-special hidden element (the browser ignores it)", () => {
    expect(pageText(page("<span hidden><p>a</span>planted</p>"))).not.toContain("planted");
  });
  it("a scope marker still blocks: an open <table> keeps </div> ignored", () => {
    expect(pageText(page("<div hidden><table><li>x</div>planted</table></div>"))).not.toContain("planted");
  });
});
