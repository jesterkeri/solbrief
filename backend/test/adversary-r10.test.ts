import { describe, expect, it } from "vitest";
import { pageText, scanPage, robotsAllows } from "../src/collectors/discovery";

const Q = "apply by december 20";
describe("adversary r10", () => {
  it("robots: /%61dmin and /%7Esecret are the same paths as /admin and /~secret (RFC 9309 2.2.2)", () => {
    expect(robotsAllows("User-agent: *\nDisallow: /admin", "/%61dmin/x")).toBe(false);
    expect(robotsAllows("User-agent: *\nDisallow: /~secret", "/%7Esecret")).toBe(false);
  });
  it("script double-escape: text after the first </script> inside <!--<script> is still script data", () => {
    expect(pageText(`<script><!--<script></script>${Q}</script><p>x</p>`)).not.toContain(Q);
  });
  it("iframe content is not rendered text", () => {
    expect(pageText(`<iframe>${Q}</iframe>`)).not.toContain(Q);
  });
  it("noembed / noframes content is not rendered text", () => {
    expect(pageText(`<noembed>${Q}</noembed><noframes>${Q}</noframes>`)).not.toContain(Q);
  });
  it("title inside iframe/svg is not the page title", () => {
    expect(scanPage(`<iframe><title>Fake</title></iframe><title>Real page</title>`).title).toBe("Real page");
    expect(scanPage(`<svg><title>Fake</title></svg><title>Real page</title>`).title).toBe("Real page");
  });
  it("entity-encoded display:none in style is hidden", () => {
    expect(pageText(`<p style="display:&#110;one">${Q}</p>`)).not.toContain(Q);
    expect(pageText(`<p style="display:&#x6e;one">${Q}</p>`)).not.toContain(Q);
    expect(pageText(`<p hid&#100;en>${Q}</p>`)).toContain(Q); // control
  });
  it("<!--> and <!---> are empty comments: later text is visible", () => {
    expect(pageText(`<!--> ${Q}`)).toContain(Q);
    expect(pageText(`<!---> ${Q}`)).toContain(Q);
  });
  it("--!> closes a comment", () => {
    expect(pageText(`<!-- x --!> ${Q}`)).toContain(Q);
  });
  it("</script foo> closes a script", () => {
    expect(pageText(`<script>1</script foo="x"> ${Q}`)).toContain(Q);
  });
});
