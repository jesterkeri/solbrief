-- Discovery agent: the daily OpenRouter call only queues candidates; each later run verifies ONE
-- (one page fetch and scan per invocation keeps CPU inside the Workers Free 10 ms budget).
CREATE TABLE discovery_queue (
  url       TEXT PRIMARY KEY,   -- normalized https URL (the dedupe key)
  candidate TEXT NOT NULL,      -- the model's proposal, JSON; nothing in it is trusted
  queued_at TEXT NOT NULL
);
CREATE TABLE discovery_state (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL               -- 'last_call' = ISO time of the last OpenRouter call
);
