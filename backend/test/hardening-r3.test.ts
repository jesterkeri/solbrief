import { describe, expect, it } from "vitest";
import { moveBucket } from "../src/collectors/prices";
import { parseList } from "../src/collectors/superteam";
import { parseEventsQuery } from "../src/index";

const q = (s: string) => new URLSearchParams(s);

describe("r3 hardening", () => {
  it("/events rejects repeated params and a since that normalizes past year 9999", () => {
    expect(parseEventsQuery(q("type=opportunity&type=sdk_major"))).toBeNull();
    expect(parseEventsQuery(q("since=9999-12-31T23:59:59-23:00"))).toBeNull();
    expect(parseEventsQuery(q("since=2026-12-01T00:00:00Z"))).not.toBeNull();
  });
  it("a duplicated slug in the Superteam list is one listing", () => {
    const item = { slug: "same-one", type: "bounty", status: "OPEN" };
    expect(parseList([item, item, { ...item, slug: "other" }]).map((l) => l.slug)).toEqual(["same-one", "other"]);
  });
  it("move buckets are signed 4-point steps", () => {
    expect([0, 3.9, 4, 8.5, -1, -4, -9].map(moveBucket)).toEqual([0, 0, 1, 2, -0, -1, -2]);
  });
});
