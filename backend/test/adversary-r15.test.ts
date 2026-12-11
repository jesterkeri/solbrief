import { describe, expect, it } from "vitest";
import { scanPage } from "../src/collectors/discovery";

const body = (b: string) => `<html><head><title>Real Title</title></head><body>${b}</body></html>`;

describe("adversary r15: text a browser does not show must not count as visible", () => {
  it("A1 inside <svg>, <textarea> is an unrendered foreign element, and its comment is a comment", () => {
    // In foreign content the tokenizer stays in the data state: no RAWTEXT, so this is a comment.
    expect(scanPage(body(`<svg><textarea><!-- planted a1 --></textarea></svg>`)).text).not.toContain("planted");
  });
  it("A2 inside <svg>, <style> is parsed as markup: a close tag inside a comment does not end it", () => {
    expect(scanPage(body(`<svg><style><!-- </style> --> planted a2 <p></svg>`)).text).not.toContain("planted");
  });
  it("A3 character data directly inside <svg> (outside <text>) is not drawn", () => {
    expect(scanPage(body(`<svg><g>planted a3</g></svg>`)).text).not.toContain("planted");
  });
  it("B1 SVG display=none presentation attribute hides the element", () => {
    expect(scanPage(body(`<svg><text display="none">planted b1</text></svg>`)).text).not.toContain("planted");
  });
  it("B2 SVG visibility=hidden presentation attribute hides the element", () => {
    expect(scanPage(body(`<svg><text visibility="hidden">planted b2</text></svg>`)).text).not.toContain("planted");
  });
  it("C1 MathML <annotation> is display:none in MathML Core", () => {
    expect(scanPage(body(`<math><semantics><mi>x</mi><annotation encoding="a">planted c1</annotation></semantics></math>`)).text).not.toContain("planted");
  });
  it("D1 children of <progress> are fallback content, not rendered", () => {
    expect(scanPage(body(`<progress>planted d1</progress>`)).text).not.toContain("planted");
  });
  it("D2 a non-selected <option> of a <select> is not shown", () => {
    expect(scanPage(body(`<select><option>one</option><option>planted d2</option></select>`)).text).not.toContain("planted");
  });
});
