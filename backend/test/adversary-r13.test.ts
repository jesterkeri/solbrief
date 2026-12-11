import { describe, expect, it } from "vitest";
import { scanPage } from "../src/collectors/discovery";

const body = (b: string) => `<html><head><title>Real Title</title></head><body>${b}</body></html>`;

describe("adversary r13: text a browser does not show", () => {
  it("Q1 a [popover] element that is not open is display:none (HTML rendering rules)", () => {
    expect(scanPage(body(`<div popover>planted one</div>`)).text).not.toContain("planted");
  });
  it("Q2 <video> fallback content is not rendered", () => {
    expect(scanPage(body(`<video>planted two</video>`)).text).not.toContain("planted");
  });
  it("Q3 <canvas> fallback content is not rendered", () => {
    expect(scanPage(body(`<canvas>planted three</canvas>`)).text).not.toContain("planted");
  });
  it("Q4 content-visibility:hidden inline style hides the subtree", () => {
    expect(scanPage(body(`<p style="content-visibility:hidden">planted four</p>`)).text).not.toContain("planted");
  });
  it("Q5 <audio> fallback content is not rendered", () => {
    expect(scanPage(body(`<audio>planted five</audio>`)).text).not.toContain("planted");
  });
});
