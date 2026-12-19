import { describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Adversary discover r21. Spec: "A stored row that cannot be read is left out and never takes a readable row's place."
// SQLite's substr() returns a text cut at its first NUL, so httpsUrl() in src/discover.ts (which builds the host and
// port from substr(url, 9)) never sees a NUL in the link's authority, and its byte-count guard compares the cut host
// with itself. The app's httpsLink() reads the whole string and refuses it, so a web find the Worker lists but the app
// cannot read takes one of the ten slots. The evidence is written as raw JSON text so the NUL stays a \u0000 escape.
// The other two tests are guards: json_extract keeps the whole text, so a NUL in source or pkg is already refused.
const NOW = Date.parse("2026-12-18T12:00:00Z");
const iso = (days: number) => new Date(NOW + days * 86_400_000).toISOString();
type Row = { id: string; type: string; evidence: string; subject?: string; deadline?: string | null; observed?: string };
type Lists = { opportunities: { id: string }[] | null; jobs: { id: string }[] | null; sdk: { id: string }[] | null };

async function discover(rows: Row[]) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  try {
    const { db, raw } = makeD1();
    for (const r of rows)
      raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, created_at) VALUES (?,?,?,?,?,?,?)")
        .run(r.id, r.type, r.observed ?? iso(-1), r.subject ?? "{}", r.evidence, r.deadline === undefined ? iso(3) : r.deadline, r.observed ?? iso(-1));
    const r = await worker.fetch(new Request("http://x/discover"), { DB: db } as Env);
    return (await r.json()) as Lists;
  } finally { vi.useRealTimers(); }
}
const ids = (l: { id: string }[] | null) => (l ?? []).map((e) => e.id);
const web = (url: string) => `{"source":"web","listingType":"hackathon","url":"${url}","title":"A hackathon","deadlineQuote":"Ends 1 Jan","foundBy":"m"}`;

describe("adversary discover r21: a NUL in a stored text", () => {
  it("ten web finds whose link host holds a NUL (the app refuses them) do not push out a readable find", async () => {
    const bad: Row[] = Array.from({ length: 10 }, (_, i) => ({ id: `bad${i}`, type: "opportunity", evidence: web("https://example.org\\u0000.invalid/x"), deadline: iso(1 + i / 100) }));
    const good: Row = { id: "good", type: "opportunity", evidence: web("https://example.org/ok"), deadline: iso(20) };
    const d = await discover([...bad, good]);
    expect(ids(d.opportunities)).toEqual(["good"]);
  });

  it("ten listings whose source is 'superteam' plus a NUL and more (the app refuses them) do not push out a readable one", async () => {
    const ev = (src: string) => `{"source":"${src}","title":"A listing","listingType":"bounty"}`;
    const bad: Row[] = Array.from({ length: 10 }, (_, i) => ({ id: `bad${i}`, type: "opportunity", evidence: ev("superteam\\u0000x"), deadline: iso(1 + i / 100) }));
    const good: Row = { id: "good", type: "opportunity", evidence: ev("superteam"), deadline: iso(20) };
    const d = await discover([...bad, good]);
    expect(ids(d.opportunities)).toEqual(["good"]);
  });

  it("a release of '@solana/kit' plus a NUL and more is not a watched package, so it is not listed", async () => {
    const ev = `{"source":"npm","version":"12.1.0","major":12,"publishedAt":"${iso(-1)}"}`;
    const d = await discover([{ id: "sdk_fake", type: "sdk_major", evidence: ev, subject: '{"pkg":"@solana/kit\\u0000-evil"}', deadline: null, observed: iso(-1) }]);
    expect(ids(d.sdk)).toEqual([]);
  });
});
