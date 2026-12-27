-- 執行身分只可讀取公開示範所需的資料。資料庫及 schema 皆不可建立物件。
REVOKE ALL ON DATABASE keel_demo FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
CREATE ROLE keel_reader LOGIN NOSUPERUSER NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 6;
GRANT CONNECT ON DATABASE keel_demo TO keel_reader;
GRANT USAGE ON SCHEMA public TO keel_reader;
GRANT SELECT ON users, platforms, accounts, tags, instruments, trades, trade_journals, daily_summaries TO keel_reader;
ALTER ROLE keel_reader SET default_transaction_read_only = on;
ALTER ROLE keel_reader SET statement_timeout = '3s';
ALTER ROLE keel_reader SET idle_in_transaction_session_timeout = '5s';
ALTER ROLE keel_reader SET lock_timeout = '1s';
ALTER ROLE keel_reader SET temp_file_limit = '8MB';
ALTER ROLE keel_reader SET search_path = pg_catalog, public;

DO $$
BEGIN
    IF (SELECT count(*) FROM users) <> 1 OR NOT EXISTS (
        SELECT 1 FROM users WHERE email = 'demo@keel.example' AND is_demo AND NOT is_admin
    ) OR (SELECT count(*) FROM accounts) <> 2 OR (SELECT count(*) FROM trades) <> 160 THEN
        RAISE EXCEPTION 'Unexpected database content, refusing to start';
    END IF;
    IF EXISTS (
        SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','f')
        AND has_table_privilege('keel_reader', c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')
    ) OR has_database_privilege('keel_reader', 'keel_demo', 'CREATE,TEMP')
        OR has_schema_privilege('keel_reader', 'public', 'CREATE') THEN
        RAISE EXCEPTION 'Unexpected write permission, refusing to start';
    END IF;
END $$;
