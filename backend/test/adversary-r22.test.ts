import { describe, expect, it } from "vitest";
import { robotsAllows } from "../src/collectors/discovery";

describe("adversary r22: robots user-agent product token", () => {
  it("a group for a different crawler (SolBriefBot2) does not apply to SolBriefBot; the * group blocks", () => {
    const robots = "User-agent: SolBriefBot2\nAllow: /\n\nUser-agent: *\nDisallow: /\n";
    expect(robotsAllows(robots, "/page")).toBe(false);
  });
  it("same with a dotted suffix", () => {
    const robots = "User-agent: SolBriefBot.old\nAllow: /\n\nUser-agent: *\nDisallow: /\n";
    expect(robotsAllows(robots, "/page")).toBe(false);
  });
});
