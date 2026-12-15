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

-- The last change each phone asked for (on, off, new answers), so one that arrives late (a request the app gave up
-- on) changes nothing. Kept for registered phones and for the last 500 others (devices.ts CHANGES_KEPT).
CREATE TABLE device_changes (
  token      TEXT PRIMARY KEY,
  change     INTEGER NOT NULL,            -- the app's own count of its requests
  mark       TEXT NOT NULL,               -- the one request that wrote this row
  off        INTEGER NOT NULL,            -- 1: that change turned alerts off; 0: on, or new answers
  changed_at TEXT NOT NULL                -- this server's clock
);
CREATE INDEX device_changes_at ON device_changes (changed_at);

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
