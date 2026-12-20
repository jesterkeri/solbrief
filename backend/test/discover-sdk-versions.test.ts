import { describe, expect, it, vi } from "vitest";
import { parseLatest } from "../src/collectors/npm";
import worker from "../src/index";
import { insertEvents } from "../src/store";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Recent SDK versions (owner's choice, 19 Dec): each newly found major, as the exact version the collector saw, when
// npm says that version was published in the last 30 days; newest publish first. No npm date: brief only.
const NOW = Date.parse("2026-12-18T12:00:00Z");
const iso = (days: number) => new Date(NOW + days * 86_400_000).toISOString();

describe("GET /discover: recent SDK versions", () => {
  it("lists the version seen with npm's date in the window, newest publish first, and leaves out the rest", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    try {
      const { db } = makeD1();
      const now = new Date(NOW);
      const rows = [
        { id: "kit12", ...parseLatest("@solana/kit", { version: "12.1.0" }, now, iso(-10)).event }, // noticed today
        { id: "web3", ...parseLatest("@solana/web3.js", { version: "3.0.0" }, now, iso(-3)).event },
        { id: "old", ...parseLatest("@coral-xyz/anchor", { version: "2.4.0" }, now, iso(-40)).event }, // noticed today
        { id: "undated", ...parseLatest("@solana/spl-token", { version: "1.0.0" }, now).event },
      ];
      await insertEvents({ DB: db } as Env, rows);
      const d = (await (await worker.fetch(new Request("http://x/discover"), { DB: db } as Env)).json()) as {
        sdk: { id: string; evidence: { version: string; publishedAt: string } }[];
      };
      expect(d.sdk.map((e) => e.id)).toEqual(["web3", "kit12"]);
      expect(d.sdk[1]!.evidence).toMatchObject({ version: "12.1.0", publishedAt: iso(-10) });
    } finally { vi.useRealTimers(); }
  });
  it("leaves out a stored publish date that is not a real ISO time (unknown date: brief only)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    try {
      const { db } = makeD1();
      const now = new Date(NOW);
      const ok = parseLatest("@solana/kit", { version: "12.1.0" }, now, iso(-2)).event;
      const rows = [
        { id: "good", ...ok },
        ...["zzz", "2026-13-45T00:00:00.000Z", "2026-12-17"].map((p, i) => ({
          id: `bad${i}`, ...ok, evidence: { ...ok.evidence, publishedAt: p },
        })),
      ];
      await insertEvents({ DB: db } as Env, rows);
      const d = (await (await worker.fetch(new Request("http://x/discover"), { DB: db } as Env)).json()) as {
        sdk: { id: string }[];
      };
      expect(d.sdk.map((e) => e.id)).toEqual(["good"]);
    } finally { vi.useRealTimers(); }
  });
});
