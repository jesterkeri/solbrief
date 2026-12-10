import { WATCHED_PACKAGES } from "../config";
import { boundedJson } from "../http";
import { eventId } from "../id";
import { insertEvents } from "../store";
import type { Env, Event } from "../types";

// GET https://registry.npmjs.org/<pkg>/latest returns the version document of the `latest`
// dist-tag (a few KB). The full packument is up to ~6 MB (@solana/kit), too big for a Worker.
// `latest` is by npm convention the stable release; if it is ever a prerelease we record an
// error instead of guessing.
const STABLE = /^(\d+)\.\d+\.\d+$/;

export function parseLatest(pkg: string, json: unknown, now: Date): { version: string; major: number; releaseUrl: string; event: Omit<Event, "id"> } {
  const v = (json as { version?: unknown })?.version;
  const m = typeof v === "string" ? STABLE.exec(v) : null;
  if (!m || typeof v !== "string") throw new Error(`latest of ${pkg} is not a stable version`);
  const major = Number(m[1]);
  const releaseUrl = `https://www.npmjs.com/package/${pkg}/v/${v}`;
  return {
    version: v, major, releaseUrl,
    // observedAt = when WE first saw this major (npm's abbreviated endpoint has no publish time).
    event: { type: "sdk_major", observedAt: now.toISOString(), subject: { pkg }, evidence: { source: "npm", url: releaseUrl, version: v, major } },
  };
}

export async function collectNpm(env: Env): Promise<number> {
  const events: Event[] = [];
  let failures = 0;
  const now = new Date();
  for (const pkg of WATCHED_PACKAGES) {
    try {
      const json = await boundedJson(`https://registry.npmjs.org/${pkg}/latest`, { maxBytes: 64 * 1024, timeoutMs: 8000 });
      const p = parseLatest(pkg, json, now);
      await env.DB.prepare(
        `INSERT INTO packages (name, version, major, release_url, checked_at) VALUES (?1,?2,?3,?4,?5)
         ON CONFLICT(name) DO UPDATE SET version=?2, major=?3, release_url=?4, checked_at=?5`,
      ).bind(pkg, p.version, p.major, p.releaseUrl, now.toISOString()).run();
      events.push({ id: await eventId("sdk", pkg, p.major), ...p.event });
    } catch (e) {
      failures++;
      console.error(`[collector:npm] ${pkg} failed: ${(e as Error).message}`);
    }
  }
  if (failures === WATCHED_PACKAGES.length) throw new Error("all packages failed");
  return insertEvents(env, events);
}
