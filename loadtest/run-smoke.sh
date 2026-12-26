#!/bin/sh
set -eu
# Only the disposable test stack has a postgres service with a tmpfs database.
: "${COMPOSE:?}"
# shellcheck disable=SC2016 # Expand the database variables inside postgres.
$COMPOSE exec -T postgres sh -c 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
INSERT INTO users (email, password_hash, display_name, role)
VALUES ('support@smoke.test', '$2y$10$M1G2Z2vGFJUnGvvTSHhjGu6QX0ojY36JHQp8ZDnKVPiGpXicbmhvq', 'Smoke Support', 'SUPPORT')
ON CONFLICT DO NOTHING;
SQL
$COMPOSE run --rm k6 run /scripts/smoke.js
