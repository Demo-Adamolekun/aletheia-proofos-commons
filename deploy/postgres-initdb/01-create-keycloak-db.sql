-- PostgreSQL initdb script for the Aletheia ProofOS v19 compose stack.
--
-- Runs once, on first init of an empty pg-data volume, as the superuser.
-- Creates the empty `keycloak` database so the keycloak compose profile has
-- somewhere to store its own state. The `aletheia` database is created by
-- the postgres image itself (POSTGRES_DB). No application tables are created
-- here: the app's Postgres migrations live in migrations/pg/ and are applied
-- by scripts/postgres-check.mjs / the operator, never by this script.
CREATE DATABASE keycloak;
