#!/usr/bin/env bash
# Generate a single transaction for psql. A truncated stream has no COMMIT.
set -euo pipefail
cd "$(dirname "$0")/../analytics/migrations"
cat <<'SQL'
\set ON_ERROR_STOP on
BEGIN;
DO $$
BEGIN
    IF current_database() <> 'helpdesk_analytics' THEN
        RAISE EXCEPTION 'Expected helpdesk_analytics';
    END IF;
END $$;
SELECT pg_advisory_xact_lock(hashtext('helpdesk.analytics.migrations'));
CREATE SCHEMA IF NOT EXISTS analytics;
CREATE TABLE IF NOT EXISTS analytics.schema_history (
    version integer PRIMARY KEY,
    filename text NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now()
);
-- Adopt manually installed V1/V2 only when all their tables exist.
-- A partial install fails on the missing regclass or duplicate CREATE TABLE.
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM analytics.schema_history) THEN
        IF to_regclass('analytics.dim_date') IS NOT NULL THEN
            PERFORM 'analytics.dim_user'::regclass, 'analytics.dim_support_agent'::regclass,
                    'analytics.dim_category'::regclass, 'analytics.fact_tickets'::regclass,
                    'analytics.support_daily_metrics'::regclass, 'analytics.support_agent_metrics'::regclass;
            INSERT INTO analytics.schema_history(version, filename) VALUES (1, 'V1__analytics_schema.sql');
        END IF;
        IF to_regclass('analytics.etl_watermark') IS NOT NULL THEN
            PERFORM 'analytics.fact_ticket_comments'::regclass, 'analytics.fact_ticket_events'::regclass;
            INSERT INTO analytics.schema_history(version, filename) VALUES (2, 'V2__incremental_load.sql');
        END IF;
    END IF;
END $$;
SQL
previous=0
files=$(printf '%s\n' V*__*.sql | sort -V)
while read -r file; do
    [[ "$file" =~ ^V([1-9][0-9]*)__[a-zA-Z0-9_]+\.sql$ ]] || exit 1
    version=${BASH_REMATCH[1]}
    (( version == previous + 1 )) || exit 1
    previous=$version
    cat <<SQL
SELECT NOT EXISTS (SELECT FROM analytics.schema_history WHERE version = $version) AS pending \gset
\if :pending
\echo Applying $file
SQL
    cat "$file"
    cat <<SQL

INSERT INTO analytics.schema_history(version, filename) VALUES ($version, '$file');
\endif
SQL
done <<< "$files"
echo 'COMMIT;'
