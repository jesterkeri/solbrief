-- The kind of a listing (bounty, hackathon or project), kept in its own column when the row is stored. Discover
-- decides which list a row belongs to from it, so a row whose evidence is later damaged still counts against its own
-- list only, never against the other (Codex discover r3, finding 4).
ALTER TABLE events ADD COLUMN kind TEXT;

UPDATE events SET kind = json_extract(evidence, '$.listingType')
WHERE type = 'opportunity' AND json_valid(evidence) AND json_type(evidence, '$.listingType') = 'text';

CREATE TRIGGER events_kind AFTER INSERT ON events
WHEN NEW.type = 'opportunity' AND json_valid(NEW.evidence) AND json_type(NEW.evidence, '$.listingType') = 'text'
BEGIN
  UPDATE events SET kind = json_extract(NEW.evidence, '$.listingType') WHERE rowid = NEW.rowid;
END;
