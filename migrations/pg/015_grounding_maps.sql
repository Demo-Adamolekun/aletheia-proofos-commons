-- Aletheia ProofOS — RFC-072 grounding maps (Postgres).
--
-- One sealed Grounding Map per advisory run whose output carries a claims
-- list: each material claim labelled bound or missing by the deterministic
-- resolution check against the run's RFC-067 retrieval snapshot. Advisory-
-- side evidence only: the map stores no aggregate score, and the release
-- gate never reads this table.
-- Mirrors migrations/012_grounding_maps.sql.

CREATE TABLE IF NOT EXISTS grounding_maps (
  id                TEXT PRIMARY KEY,
  matter_id         TEXT NOT NULL REFERENCES matters(id),
  recommendation_id TEXT NOT NULL,
  record_json       TEXT NOT NULL,
  record_hash       TEXT NOT NULL,
  created_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS grounding_maps_matter ON grounding_maps(matter_id);
CREATE INDEX IF NOT EXISTS grounding_maps_recommendation ON grounding_maps(recommendation_id);
