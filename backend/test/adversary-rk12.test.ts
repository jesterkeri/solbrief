import { describe, expect, it } from "vitest";
import { rank, type UserProfile } from "../src/ranker";
import { sponsorOf, toEvent } from "../src/collectors/superteam";
import { scanPage } from "../src/collectors/discovery";

// Adversary pass rk12. Inputs built with the repo's own collectors; shapes follow
// test/fixtures/superteam_detail.json (real response, 2026-12-10): eligibility items carry
// {type, order, optional, question}.
const now = new Date("2026-12-13T12:00:00Z");
const ahead = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();
const user: UserProfile = { followedTokens: [], followedPools: [], holdings: {}, skills: ["Video"], declaredPackages: {}, pushedEventIds: [] };

describe("adversary rk12", () => {
  it("D1: a question the listing marks optional is not described as one applicants must answer", async () => {
    const e = await toEvent({
      slug: "optional-q", title: "T", type: "bounty", deadline: ahead(12), skills: [{ skills: "Video", subskills: [] }],
      eligibility: [{ type: "text", order: 1, optional: true, question: "Share your portfolio link" }],
    });
    expect(e.requirements?.eligibility).not.toMatch(/must/i);
    const why = rank(user, [{ ...e, observedAt: new Date(now.getTime() - 3_600_000).toISOString() }], now).reasons[e.id]!.join(" ");
    expect(why).not.toMatch(/must answer/i);
  });

  it("D2: a sponsor name cut at 100 units is cut between whole characters and marked", () => {
    const name = "a".repeat(99) + "\u{1F600}" + "tail";
    const s = sponsorOf({ name }).sponsor!;
    expect(s.length).toBeLessThanOrEqual(100);
    expect(s).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
    expect(s.endsWith("…")).toBe(true);
  });

  it("D3: a page title's named and numeric character entities are shown as the characters the page displays", () => {
    const t = scanPage("<html><head><title>Solana Hackathon &ndash; Spring 2026 &#8211; Cash Prizes</title></head><body>solana hackathon</body></html>").title!;
    expect(t).not.toMatch(/&(?:[a-z]+|#\d+|#x[0-9a-f]+);/i);
  });

  it("D4: a title that displays the literal text &lt; is not decoded a second time into <", () => {
    // "&amp;lt;" is shown by a browser as the text "&lt;"; the title must keep that text.
    const t = scanPage("<html><head><title>Cash &amp;lt;Prizes&amp;gt; Hackathon</title></head><body>solana hackathon</body></html>").title!;
    expect(t).toBe("Cash &lt;Prizes&gt; Hackathon");
  });
});
