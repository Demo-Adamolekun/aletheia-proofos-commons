-- V18 incremental defense: a database writer must not be able to create an apparently
-- authenticated matter event using only knowledge and write access to SQLite.
-- Attestations are signed by the application's Ed25519 key before the transaction commits.
-- Existing v17 events are intentionally NOT re-signed: retroactive signatures would imply
-- provenance the migration cannot establish. The release gate therefore refuses to act on
-- legacy matters until a separately reviewed migration process is implemented.
CREATE TABLE event_attestations (
  scope         TEXT NOT NULL,
  seq           INTEGER NOT NULL CHECK (seq >= 1),
  event_hash    TEXT NOT NULL,
  envelope_json TEXT NOT NULL,
  PRIMARY KEY (scope, seq),
  FOREIGN KEY (scope, seq) REFERENCES events(scope, seq)
);
CREATE TRIGGER event_attestations_no_update BEFORE UPDATE ON event_attestations
BEGIN SELECT RAISE(ABORT, 'event attestations are append-only'); END;
CREATE TRIGGER event_attestations_no_delete BEFORE DELETE ON event_attestations
BEGIN SELECT RAISE(ABORT, 'event attestations are append-only'); END;
