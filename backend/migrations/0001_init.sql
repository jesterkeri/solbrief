CREATE TABLE events (
  id          TEXT PRIMARY KEY,          -- <prefix>_<32 hex>, deterministic, dedupe key
  type        TEXT NOT NULL CHECK (type IN ('price_move','liquidity_withdrawal','opportunity','sdk_major')),
  observed_at TEXT NOT NULL,             -- ISO 8601 UTC, original timestamp
  subject     TEXT NOT NULL,             -- JSON
  evidence    TEXT NOT NULL,             -- JSON
  deadline    TEXT,                      -- ISO, opportunities
  requirements TEXT,                     -- JSON
  created_at  TEXT NOT NULL
);
CREATE INDEX events_observed_at ON events (observed_at DESC, id);
CREATE INDEX events_type_observed_at ON events (type, observed_at DESC, id);

-- Latest stable release per watched npm package.
CREATE TABLE packages (
  name        TEXT PRIMARY KEY,
  version     TEXT NOT NULL,
  major       INTEGER NOT NULL,
  release_url TEXT NOT NULL,
  checked_at  TEXT NOT NULL
);

-- Response cache for the CoinGecko proxy (the Workers Cache API does not work on workers.dev).
CREATE TABLE cache (
  key        TEXT PRIMARY KEY,
  body       TEXT NOT NULL,
  expires_at INTEGER NOT NULL            -- unix seconds
);

-- Last outcome per collector, for diagnosis. Error text is generic (no URLs, no secrets).
CREATE TABLE collector_runs (
  collector  TEXT PRIMARY KEY,
  ran_at     TEXT NOT NULL,
  ok         INTEGER NOT NULL,
  inserted   INTEGER NOT NULL DEFAULT 0,
  error      TEXT
);
