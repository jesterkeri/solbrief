import { describe, expect, it } from "vitest";
import { scanPage } from "../src/collectors/discovery";

describe("adversary r11", () => {
  it("a custom element named like a raw-text element is ordinary visible text", () => {
    const html = `<html><head><title>Real</title></head><body><script-x style="color:red">Submissions close December 20, 2026. Solana hackathon</script-x></body></html>`;
    expect(scanPage(html).text).toContain("submissions close december 20, 2026");
  });
  it("a custom element title-x does not title the page", () => {
    const html = `<html><head><title-x style="a">Fake</title><title>Real Title</title></head><body>x</body></html>`;
    expect(scanPage(html).title).toBe("Real Title");
  });
  it("closed dialog, datalist and rp are not shown", () => {
    const html = `<body><dialog>planted one</dialog><datalist><option>planted two</option></datalist><ruby>a<rp>planted three</rp></ruby></body>`;
    const t = scanPage(html).text;
    expect(t).not.toContain("planted");
  });
  it("a later display declaration wins over an earlier display:none", () => {
    const html = `<body><p style="display:none;display:block">genuine quote here</p></body>`;
    expect(scanPage(html).text).toContain("genuine quote here");
  });
  it("a CSS comment holding display:none hides nothing", () => {
    const html = `<body><p style="/* display:none */color:red">genuine quote here</p></body>`;
    expect(scanPage(html).text).toContain("genuine quote here");
  });
});
