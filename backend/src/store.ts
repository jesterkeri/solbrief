import type { Env, Event } from "./types";

// INSERT OR IGNORE: a deterministic id means re-collecting never duplicates or rewrites a row.
// One db.batch = one subrequest regardless of row count (Free plan: 50 subrequests per invocation).
export async function insertEvents(env: Env, events: Event[]): Promise<number> {
  if (events.length === 0) return 0;
  const stmt = env.DB.prepare(
    `INSERT OR IGNORE INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
  );
  const now = new Date().toISOString();
  const results = await env.DB.batch(
    events.map((e) =>
      stmt.bind(e.id, e.type, e.observedAt, JSON.stringify(e.subject), JSON.stringify(e.evidence), e.deadline ?? null,
        e.requirements ? JSON.stringify(e.requirements) : null, now),
    ),
  );
  return results.reduce((n, r) => n + (r.meta.changes ?? 0), 0);
}

export function rowToEvent(r: Record<string, unknown>): Event {
  return {
    id: r.id as string,
    type: r.type as Event["type"],
    observedAt: r.observed_at as string,
    subject: JSON.parse(r.subject as string),
    evidence: JSON.parse(r.evidence as string),
    ...(r.deadline ? { deadline: r.deadline as string } : {}),
    ...(r.requirements ? { requirements: JSON.parse(r.requirements as string) } : {}),
    ...(typeof r.created_at === "string" ? { storedAt: r.created_at } : {}),
    ...(typeof r.seq === "number" ? { seq: r.seq } : {}),
  };
}
