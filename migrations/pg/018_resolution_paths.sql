-- Aletheia ProofOS — RFC-068 resolution path sets and path selections (Postgres).
--
-- One sealed Resolution Path Set per advisory run that produces candidate
-- paths under the extended advisor contract, framed against the run's
-- RFC-067 retrieval snapshot; and the human Path Selection records made
-- against a set. Advisory-side records only: a selection changes nothing
-- by itself, and the release gate never reads either table.
-- Mirrors migrations/015_resolution_paths.sql.

CREATE TABLE IF NOT EXISTS resolution_path_sets (
  id                TEXT PRIMARY KEY,
  matter_id         TEXT NOT NULL REFERENCES matters(id),
  recommendation_id TEXT NOT NULL,
  record_json       TEXT NOT NULL,
  record_hash       TEXT NOT NULL,
  created_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS resolution_path_sets_matter ON resolution_path_sets(matter_id);
CREATE INDEX IF NOT EXISTS resolution_path_sets_recommendation ON resolution_path_sets(recommendation_id);

CREATE TABLE IF NOT EXISTS path_selections (
  id          TEXT PRIMARY KEY,
  matter_id   TEXT NOT NULL REFERENCES matters(id),
  path_set_id TEXT NOT NULL,
  record_json TEXT NOT NULL,
  record_hash TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS path_selections_matter ON path_selections(matter_id);
CREATE INDEX IF NOT EXISTS path_selections_set ON path_selections(path_set_id);
