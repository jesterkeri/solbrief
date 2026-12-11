import { describe, expect, it } from "vitest";
import { robotsAllows, scanPage } from "../src/collectors/discovery";
import { cpuMs } from "./cpu";

const body = (b: string, head = "<title>Real Title</title>") => `<html><head>${head}</head><body>${b}</body></html>`;

describe("adversary r12", () => {
  it("P1 invalid later display declaration is ignored by a browser, so display:none stays", () => {
    expect(scanPage(body(`<p style="display:none;display:garbage">planted one</p>`)).text).not.toContain("planted");
  });
  it("P2 a ; inside a CSS string does not end the declaration", () => {
    expect(scanPage(body(`<p style="display:none;font-family:'x;display:block'">planted two</p>`)).text).not.toContain("planted");
  });
  it("P3 CSS escape spells none", () => {
    expect(scanPage(body(`<p style="display:\\6e one">planted three</p>`)).text).not.toContain("planted");
  });
  it("P4 visibility:collapse hides a non-table element", () => {
    expect(scanPage(body(`<p style="visibility:collapse">planted four</p>`)).text).not.toContain("planted");
  });
  it("P5 closed details content is not shown", () => {
    expect(scanPage(body(`<details><summary>s</summary>planted five</details>`)).text).not.toContain("planted");
  });
  it("P6 svg desc/defs are not rendered", () => {
    expect(scanPage(body(`<svg><desc>planted six</desc><defs><text>planted seven</text></defs></svg>`)).text).not.toContain("planted");
  });
  it("P7 title: first title element wins even if short", () => {
    expect(scanPage(body("x", "<title>ab</title><title>Second Real</title>")).title).toBeUndefined();
  });
  it("P8 xmp is raw text, a title inside it is not a title", () => {
    expect(scanPage(`<xmp><title>Fake Title</title></xmp><title>Real Title</title>`).title).toBe("Real Title");
  });
  it("P9 inline markup does not split a word (20<sup>th</sup>)", () => {
    expect(scanPage(body(`<p>Deadline: December 20<sup>th</sup></p>`)).text).toContain("december 20th");
  });
  it("P10 textarea text is shown", () => {
    expect(scanPage(body(`<textarea>genuine quote</textarea>`)).text).toContain("genuine quote");
  });
  it("P12 robots with lone CR line ends", () => {
    expect(robotsAllows("User-agent: *\rDisallow: /", "/x")).toBe(false);
  });
  it("P13 hidden elements with distinct names plus a tag-dense page stay inside the 10 ms budget", () => {
    // each skipElement call re-scans the rest of the page with indexOf for a name that does not recur
    let s = "<p>Solana</p>";
    for (let i = 0; i < 20; i++) s += `<a${i} hidden></a${i}>`;
    s += "<<<<<<<<".repeat(Math.floor((128 * 1024 - s.length) / 8));
    expect(cpuMs(() => scanPage(s))).toBeLessThan(10);
  });
});
