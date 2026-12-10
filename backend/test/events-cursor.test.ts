import { describe, expect, it } from "vitest";
import { parseEventsQuery } from "../src/index";

const q = (s: string) => new URLSearchParams(s);
describe("/events polling cursor", () => {
  it("accepts after=<seq> and rejects junk", () => {
    expect(parseEventsQuery(q("after=0"))).toEqual({ after: 0, limit: 50 });
    expect(parseEventsQuery(q("after=12345&limit=10"))).toEqual({ after: 12345, limit: 10 });
    for (const bad of ["after=-1", "after=abc", "after=1.5", "after=1234567890123456", "after=1&after=2", "after="]) expect(parseEventsQuery(q(bad)), bad).toBeNull();
  });
});
