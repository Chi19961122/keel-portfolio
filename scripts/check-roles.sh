#!/usr/bin/env bash
# Inspect effective rights via the same Unix peer and database as the app, without changing any rows.
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose exec -T -u keel_reader portfolio psql -h /run/keel -d keel_demo -X -q -v ON_ERROR_STOP=1 <<'SQL'
DO $$
BEGIN
    IF current_user <> 'keel_reader' OR current_setting('transaction_read_only') <> 'on'
        OR (SELECT count(*) FROM users) <> 1 OR (SELECT count(*) FROM trades) <> 160
        OR current_setting('listen_addresses') <> '' THEN
        RAISE EXCEPTION 'Unexpected session';
    END IF;
    IF EXISTS (
        SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','f')
        AND has_table_privilege(current_user, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')
    ) OR has_schema_privilege(current_user, 'public', 'CREATE')
        OR has_database_privilege(current_user, 'keel_demo', 'TEMP,CREATE') THEN
        RAISE EXCEPTION 'Write privileges detected';
    END IF;
END $$;
SQL
echo 'Verified peer identity, SELECT-only role, no database TCP listener.'
