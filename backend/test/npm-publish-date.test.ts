import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseLatest, parsePublishDate } from "../src/collectors/npm";

const fx = (n: string) => JSON.parse(readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8"));

describe("sdk_major publish date (real recorded npm responses)", () => {
  const search = fx("npm_search_solana_kit.json");
  it("dates the release from npm search when the version matches /latest", () => {
    expect(parsePublishDate("@solana/kit", "8.6.0", search)).toBe("2026-10-28T20:02:03.258Z");
  });
  it("trusts no date for another version or another package", () => {
    expect(parsePublishDate("@solana/kit", "8.5.0", search)).toBeUndefined();
    expect(parsePublishDate("@solana/web3.js", "8.6.0", search)).toBeUndefined();
    expect(parsePublishDate("@solana/kit", "8.6.0", { objects: "nope" })).toBeUndefined();
  });
  it("observedAt is the publish time when known, first-seen time otherwise", () => {
    const latest = fx("npm_latest_solana_kit.json");
    const now = new Date("2026-12-10T22:00:00Z");
    const dated = parseLatest("@solana/kit", latest, now, "2026-10-28T20:02:03.258Z");
    expect(dated.event.observedAt).toBe("2026-10-28T20:02:03.258Z");
    expect(dated.event.evidence.publishedAt).toBe("2026-10-28T20:02:03.258Z");
    const undated = parseLatest("@solana/kit", latest, now);
    expect(undated.event.observedAt).toBe(now.toISOString());
    expect(undated.event.evidence.publishedAt).toBeUndefined();
  });
});
