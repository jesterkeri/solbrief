import { WATCHED_PACKAGES } from "../config";
import { boundedJson, UpstreamError } from "../http";
import { eventId } from "../id";
import { PartialRunError } from "../runner";
import { insertEvents } from "../store";
import type { Env, Event } from "../types";
import { isoOrUndefined } from "../values";

// GET https://registry.npmjs.org/<pkg>/latest returns the version document of the `latest`
// dist-tag (a few KB). The full packument is up to ~6 MB (@solana/kit), too big for a Worker.
// `latest` is by npm convention the stable release; if it is ever a prerelease we record an
// error instead of guessing.
const STABLE = /^(\d+)\.\d+\.\d+$/;

// Registry search returns, per package, the version and `date` of its latest publish. Used only to
// date the release; the version itself comes from the authoritative /latest document.
// https://github.com/npm/registry/blob/main/docs/REGISTRY-API.md (GET /-/v1/search)
export function parsePublishDate(pkg: string, version: string, json: unknown): string | undefined {
  const objects = (json as { objects?: unknown })?.objects;
  if (!Array.isArray(objects)) return undefined;
  const p = objects.map((o) => (o as { package?: Record<string, unknown> })?.package).find((x) => x?.name === pkg);
  if (!p || p.version !== version) return undefined; // only trust a date for the exact same version
  return isoOrUndefined(p.date);
}

export function parseLatest(pkg: string, json: unknown, now: Date, publishedAt?: string): { version: string; major: number; releaseUrl: string; event: Omit<Event, "id"> } {
  const v = (json as { version?: unknown })?.version;
  const m = typeof v === "string" ? STABLE.exec(v) : null;
  if (!m || typeof v !== "string") throw new Error(`latest of ${pkg} is not a stable version`);
  const major = Number(m[1]);
  // A major the ranker cannot use (not a whole number under 1000) is refused like an unstable version:
  // the package keeps its last recorded major, so one bad answer can never hide the next real major
  // (adversary rk49).
  if (!Number.isSafeInteger(major) || major >= 1000) throw new Error(`latest of ${pkg} has an unusable major`);
  const releaseUrl = `https://www.npmjs.com/package/${pkg}/v/${v}`;
  return {
    version: v, major, releaseUrl,
    // evidence.publishedAt is the publish time of evidence.version (present only when npm gives it).
    // observedAt is the major's release time only when this version IS the major's first release
    // (X.0.0); otherwise it is when we first saw the major.
    event: { type: "sdk_major", observedAt: (publishedAt && v === `${major}.0.0` ? publishedAt : undefined) ?? now.toISOString(), subject: { pkg }, evidence: { source: "npm", url: releaseUrl, version: v, major, ...(publishedAt ? { publishedAt } : {}) } },
  };
}

export async function collectNpm(env: Env): Promise<number> {
  const events: Event[] = [];
  // Each package's last seen major is written only after the events are stored, so a failed insert
  // leaves the old major and the next run finds the new one again (adversary rk32). Event ids are
  // deterministic, so a retry after a failed packages write inserts nothing twice.
  const seen: D1PreparedStatement[] = [];
  let failures = 0;
  const failed: string[] = [];
  // Packages whose version was read but whose publish date was not: the run is partial, not clean, while the release
  // may be missing from Discover (Codex discover r3, 11). Not a failed package: its version is still recorded.
  const undated: string[] = [];
  const now = new Date();
  for (const pkg of WATCHED_PACKAGES) {
    try {
      const json = await boundedJson(`https://registry.npmjs.org/${pkg}/latest`, { maxBytes: 64 * 1024, timeoutMs: 8000 });
      let publishedAt: string | undefined;
      let dateLookupFailed = false;
      const v = (json as { version?: unknown })?.version;
      if (typeof v === "string") {
        try {
          const search = await boundedJson(`https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(pkg)}&size=5`, { maxBytes: 128 * 1024, timeoutMs: 8000 });
          // A body that is not a search answer (a rate-limit or error JSON with status 200), or an entry
          // for this exact version whose date is present but unreadable, says nothing about the
          // version: the lookup failed (adversary rk45c). An answer without this version, or with no
          // date for it, is an answer.
          const objects = (search as { objects?: unknown })?.objects;
          const entry = Array.isArray(objects)
            ? objects.map((o) => (o as { package?: Record<string, unknown> })?.package).find((x) => x?.name === pkg)
            : undefined;
          publishedAt = parsePublishDate(pkg, v, search);
          if (!Array.isArray(objects) || (entry?.version === v && entry.date !== undefined && publishedAt === undefined)) {
            dateLookupFailed = true;
            console.error(`[collector:npm] ${pkg} publish date unavailable: not a search answer or unreadable date`);
          }
        } catch (e) {
          dateLookupFailed = true;
          console.error(`[collector:npm] ${pkg} publish date unavailable: ${(e as Error).message}`);
        }
      }
      const p = parseLatest(pkg, json, now, publishedAt);
      const prev = await env.DB.prepare(`SELECT major FROM packages WHERE name = ?1`).bind(pkg).first<{ major: number }>();
      // A new major is news only when it changes from the one we last saw, or, on first sight, when
      // the latest release is the major's own X.0.0 (so its date is real). Otherwise first sight is
      // a silent baseline: an old major is never presented as new.
      const isNew = prev ? p.major > prev.major : p.version === `${p.major}.0.0` && p.event.evidence.publishedAt !== undefined;
      if (isNew) events.push({ id: await eventId("sdk", pkg, p.major), ...p.event });
      // First sight of an X.0.0 whose date lookup failed: whether it is news is unknown, so the package
      // is not recorded and the next run decides again (adversary rk34, rk45c). A search that answers
      // without a date for it is a silent baseline, as above.
      // It counts as a failed package, so a lasting search outage shows as a partial or failed run, never
      // as a clean one (adversary rk55c).
      if (!prev && !isNew && dateLookupFailed && p.version === `${p.major}.0.0`) {
        failures++;
        failed.push(`${pkg}: publish date unavailable`);
        continue;
      }
      if (dateLookupFailed) undated.push(`${pkg}: publish date unavailable`);
      // The major's event was stored without a date (npm's date lookup failed then): once npm gives the date of that
      // exact version, it is added, so Discover can list it (Codex discover r3, 3). Only a missing date is filled; the
      // version and everything else stay as first seen.
      if (prev && !isNew && p.event.evidence.publishedAt !== undefined)
        seen.push(env.DB.prepare(
          `UPDATE events SET evidence = json_set(evidence, '$.publishedAt', ?1)
           WHERE id = ?2 AND type = 'sdk_major' AND json_valid(evidence)
             AND json_extract(evidence, '$.version') = ?3 AND json_type(evidence, '$.publishedAt') IS NULL`,
        ).bind(p.event.evidence.publishedAt, await eventId("sdk", pkg, p.major), p.version));
      // Queued only once this package's event, when it has one, was built: a failure above leaves the
      // package as last seen, so the next run finds the new major again (Codex ranker r6).
      seen.push(env.DB.prepare(
        `INSERT INTO packages (name, version, major, release_url, checked_at) VALUES (?1,?2,?3,?4,?5)
         ON CONFLICT(name) DO UPDATE SET version=?2, major=?3, release_url=?4, checked_at=?5`,
      ).bind(pkg, p.version, p.major, p.releaseUrl, now.toISOString()));
    } catch (e) {
      failures++;
      failed.push(`${pkg}: ${e instanceof UpstreamError ? e.message : "internal error"}`);
      console.error(`[collector:npm] ${pkg} failed: ${(e as Error).message}`);
    }
  }
  if (failures === WATCHED_PACKAGES.length) throw new Error("all packages failed");
  const inserted = await insertEvents(env, events);
  if (seen.length) await env.DB.batch(seen);
  // Some packages failed: recorded as a partial run with what was stored, as for liquidity and Superteam
  // (adversary rk50c suspicion).
  if (failures || undated.length)
    throw new PartialRunError(inserted, `npm partly failed (${inserted} stored): ${[...failed, ...undated].join("; ")}`);
  return inserted;
}
