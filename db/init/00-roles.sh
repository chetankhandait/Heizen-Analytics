#!/bin/sh
# Runs once, on first creation of the postgres volume (docker-entrypoint-initdb.d).
# Creates the application owner role, the read-only analytics role used by
# Grafana + Metabase, and a separate database for Metabase's own metadata.
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<SQL
CREATE ROLE app_user     LOGIN PASSWORD '${APP_DB_PASSWORD}';
CREATE ROLE analytics_ro LOGIN PASSWORD '${ANALYTICS_RO_PASSWORD}';
ALTER  ROLE analytics_ro SET default_transaction_read_only = on;
CREATE ROLE metabase_app LOGIN PASSWORD '${MB_DB_PASSWORD}';
CREATE DATABASE metabase OWNER metabase_app;
REVOKE ALL ON DATABASE metabase FROM PUBLIC;
GRANT CREATE ON DATABASE "${POSTGRES_DB}" TO app_user;
SQL
