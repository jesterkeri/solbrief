-- Superteam listings we fetched details for but did not store (private, or the detail call failed).
-- Skipped until `retry_after` so they do not take the per-run detail budget every hour.
CREATE TABLE listing_skips (
  slug        TEXT PRIMARY KEY,
  reason      TEXT NOT NULL CHECK (reason IN ('private','failed')),
  retry_after TEXT NOT NULL              -- ISO 8601 UTC
);
-- /events?since= filters on when WE stored the event, so a poller never misses an event whose
-- original timestamp (observed_at) is older than its last poll.
CREATE INDEX events_created_at ON events (created_at DESC, id);
