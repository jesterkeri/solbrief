-- Phones that receive alerts. token = the Expo push token (the only identity; knowing it is what
-- lets a caller change or remove its profile). profile = the ranker's UserProfile without
-- pushedEventIds (that comes from `pushes`).
CREATE TABLE devices (
  token         TEXT PRIMARY KEY,
  profile       TEXT NOT NULL,            -- JSON
  registered_at TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  checked_at    TEXT                      -- ISO; last run that ranked for it (runs take the least recent first)
);

-- A phone just removed. A registration its app made before that can still arrive late (a request the app gave
-- up on); it must not bring the phone back. Rows over 10 minutes old are deleted at the next removal.
CREATE TABLE removals (
  token      TEXT PRIMARY KEY,
  sent_at    INTEGER NOT NULL,            -- the phone's clock, ms: when the app asked for the removal
  removed_at TEXT NOT NULL                -- this server's clock
);

-- One row per (device, event) ever alerted. The row is written BEFORE the send, so an event is
-- alerted at most once per device even when a send fails or its outcome is unknown.
CREATE TABLE pushes (
  token    TEXT NOT NULL,
  event_id TEXT NOT NULL,
  push_id  TEXT NOT NULL,                 -- sent in the notification's data; the app keys taps by it
  sent_at  TEXT NOT NULL,
  status   TEXT NOT NULL,                 -- claimed | sent | failed
  ticket   TEXT,                          -- Expo ticket id when sent, or Expo's error code
  PRIMARY KEY (token, event_id)
);
CREATE INDEX pushes_event ON pushes (event_id);
CREATE INDEX pushes_token_sent ON pushes (token, sent_at);
