// Token checker, adversary round 17. The phone normalises what a person types (app token-api.ts searchText: same rules
// as searchQuery here, one leading "$" dropped) and sends the result; the Worker normalises it AGAIN. So the Worker's
// normal form must be a fixed point, or a query the phone accepts and sends is one the Worker refuses: "$$a" is sent
// by the phone as "$a" (checked on the phone: asked URL is /coingecko/search?query=%24a), and searchQuery("$a") is
// null (one letter left), so the route answers 400 and the screen says "The server answered 400 for the search."
// Run: cd backend && npx vitest run test/adversary-r17-search-query-idempotent.test.ts
import { describe, expect, it } from "vitest";
import { buildUpstream, searchQuery } from "../src/proxy";

describe("searchQuery is its own fixed point", () => {
  it("accepts again what it returned, for names that start with more than one $", () => {
    for (const typed of ["$$a", "$$1", "$$ǅ", "$$ß ", "$$ab", "$$$ab"]) {
      const first = searchQuery(typed);
      if (first === null) continue; // refused on the phone too: the notice "Nothing to search for"
      expect(
        searchQuery(first),
        `${JSON.stringify(typed)} -> ${JSON.stringify(first)}`,
      ).toBe(first);
      expect(() =>
        buildUpstream("search", new URLSearchParams({ query: first })),
      ).not.toThrow();
    }
  });
});
