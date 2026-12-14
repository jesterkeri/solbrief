// A D1 stand-in over node:sqlite with the real migrations applied, so push tests run real SQL.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

type Bound = { sql: string; args: unknown[] };

export function makeD1(): { db: D1Database; raw: DatabaseSync } {
  const raw = new DatabaseSync(":memory:");
  const dir = join(__dirname, "..", "..", "migrations");
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql")).sort()) raw.exec(readFileSync(join(dir, f), "utf8"));
  const exec = (b: Bound) => {
    const st = raw.prepare(b.sql);
    const args = b.args.map((a) => (typeof a === "boolean" ? Number(a) : a)) as never[];
    if (/^\s*(SELECT|WITH)/i.test(b.sql)) return { results: st.all(...args) as Record<string, unknown>[], meta: { changes: 0 } };
    const r = st.run(...args);
    return { results: [], meta: { changes: Number(r.changes) } };
  };
  const stmt = (sql: string, args: unknown[] = []) => ({
    __b: { sql, args } as Bound,
    bind: (...a: unknown[]) => stmt(sql, a),
    all: async () => exec({ sql, args }),
    first: async () => exec({ sql, args }).results[0] ?? null,
    run: async () => exec({ sql, args }),
  });
  const db = {
    prepare: (sql: string) => stmt(sql),
    batch: async (list: { __b: Bound }[]) => {
      raw.exec("BEGIN");
      try {
        const out = list.map((s) => exec(s.__b));
        raw.exec("COMMIT");
        return out;
      } catch (e) {
        raw.exec("ROLLBACK");
        throw e;
      }
    },
  };
  return { db: db as unknown as D1Database, raw };
}
