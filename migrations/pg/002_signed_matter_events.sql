-- PostgreSQL port of migrations/002_signed_matter_events.sql (v18).
-- Same rule as SQLite: attestations are append-only; existing v17 events are
-- intentionally NOT re-signed.

CREATE TABLE event_attestations (
  scope         TEXT NOT NULL,
  seq           INTEGER NOT NULL CHECK (seq >= 1),
  event_hash    TEXT NOT NULL,
  envelope_json TEXT NOT NULL,
  PRIMARY KEY (scope, seq),
  FOREIGN KEY (scope, seq) REFERENCES events(scope, seq)
);

CREATE TRIGGER event_attestations_no_change BEFORE UPDATE OR DELETE ON event_attestations FOR EACH ROW EXECUTE FUNCTION forbid_change();
