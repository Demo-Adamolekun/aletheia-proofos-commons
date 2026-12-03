-- Aletheia ProofOS — RFC-067 retrieval snapshots (SQLite parity file).
--
-- One sealed record per advisory run: the exact bounded retrieval set the
-- advisor was shown (included sources, excluded sources with reasons, and
-- the deduplication trace), hash-bound into the recommendation it fed.
-- Advisory-side evidence only: the release gate never reads this table.

CREATE TABLE IF NOT EXISTS retrieval_snapshots (
  id                TEXT PRIMARY KEY,
  matter_id         TEXT NOT NULL REFERENCES matters(id),
  recommendation_id TEXT NOT NULL,
  record_json       TEXT NOT NULL,
  record_hash       TEXT NOT NULL,
  created_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS retrieval_snapshots_matter ON retrieval_snapshots(matter_id);
CREATE INDEX IF NOT EXISTS retrieval_snapshots_recommendation ON retrieval_snapshots(recommendation_id);
