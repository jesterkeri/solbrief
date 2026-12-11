import { describe, expect, it } from "vitest";
import { robotsAllows, scanPage } from "../src/collectors/discovery";
import { cpuMs } from "./cpu";

const body = (b: string) => `<html><head><title>Real Title</title></head><body>${b}</body></html>`;

describe("adversary r14", () => {
  it("A1 a close tag inside a comment inside a hidden element must not end the hidden element", () => {
    expect(scanPage(body(`<div hidden><!-- </div> -->planted one</div>`)).text).not.toContain("planted");
  });
  it("A2 a close tag inside a script string inside a hidden element must not end it", () => {
    expect(scanPage(body(`<div hidden><script>var a="</div>";</script>planted two</div>`)).text).not.toContain("planted");
  });
  it("A3 a close tag inside a quoted attribute inside a hidden element must not end it", () => {
    expect(scanPage(body(`<div hidden><a title="</div>">x</a>planted three</div>`)).text).not.toContain("planted");
  });
  it("B1 a title after a U+0130 character is still the page's own title", () => {
    const html = `<!-- İİİİİİİİİİ --><html><head><title>Real Title Here</title></head><body>solana</body></html>`;
    expect(scanPage(html).title).toBe("Real Title Here");
  });
  it("C1 common named entities (&ndash; &rsquo;) decode so a verbatim quote matches", () => {
    expect(scanPage(body(`Submissions close December 20 &ndash; don&rsquo;t miss`)).text).toContain("december 20 – don’t miss");
  });
  it("D1 <object> fallback is not shown when the object loads", () => {
    expect(scanPage(body(`<object data="a.png" type="image/png">planted four</object>`)).text).not.toContain("planted");
  });
  it("E1 robots CPU with non-ASCII rules stays under 10 ms", () => {
    const rule = "Disallow: /" + "é".repeat(4000) + "\n";
    const robots = "User-agent: *\n" + rule.repeat(7);
    expect(cpuMs(() => robotsAllows(robots, "/abc"))).toBeLessThan(5);
  });
});
