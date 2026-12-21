-- New-version alerts (src/release.ts). One row per published APK, added by the operator with wrangler, never through
-- an HTTP route. Each push run announces the newest row with published_at <= now < until to every phone that
-- registered before published_at and was not sent it yet. Times are toISOString text (compared as text).
CREATE TABLE releases (
  id           TEXT PRIMARY KEY,          -- rel_<version with dots as dashes>, e.g. rel_1-0-2; the alert's eventId
  version      TEXT NOT NULL,             -- shown in the alert title: "Sol Brief 1.0.2 is out"
  url          TEXT NOT NULL,             -- https; the card's "Read the release notes" button opens it
  published_at TEXT NOT NULL,
  until        TEXT NOT NULL              -- after this, no more alerts; the card is still served while the row exists
);
