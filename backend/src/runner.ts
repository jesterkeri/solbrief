import { MissingKeyError } from "./coingecko";
import { UpstreamError } from "./http";
import type { Env } from "./types";

// A collector whose secret is not configured: recorded as a failed run naming the secret.
export class MissingSecretError extends Error {
  constructor(public readonly secret: string) { super(`${secret} is not configured`); }
}

// Some work was stored but some failed: the run is recorded as failed, with what it did store.
export class PartialFailureError extends Error {
  constructor(public readonly inserted: number, message: string) { super(message); }
}

// Runs one collector, logs a generic outcome, records it in collector_runs. Never throws.
export async function runCollector(env: Env, name: string, fn: () => Promise<number>): Promise<void> {
  let ok = 1, inserted = 0, error: string | null = null;
  try {
    inserted = await fn();
  } catch (e) {
    ok = 0;
    error = e instanceof MissingKeyError ? "missing COINGECKO_API_KEY (CoinGecko collectors cannot run without it)"
      : e instanceof MissingSecretError ? `missing ${e.secret}`
      : e instanceof UpstreamError ? e.message
      : e instanceof PartialFailureError ? e.message
      : "internal error";
    if (e instanceof PartialFailureError) inserted = e.inserted;
    if (!(e instanceof MissingKeyError) && !(e instanceof MissingSecretError) && !(e instanceof UpstreamError) && !(e instanceof PartialFailureError)) console.error(`[collector:${name}]`, (e as Error)?.name);
  }
  console.log(`[collector:${name}] ok=${ok} inserted=${inserted}${error ? " error=" + error : ""}`);
  try {
    await env.DB.prepare(
      `INSERT INTO collector_runs (collector, ran_at, ok, inserted, error) VALUES (?1,?2,?3,?4,?5)
       ON CONFLICT(collector) DO UPDATE SET ran_at=?2, ok=?3, inserted=?4, error=?5`,
    ).bind(name, new Date().toISOString(), ok, inserted, error).run();
  } catch { /* logging only */ }
}
