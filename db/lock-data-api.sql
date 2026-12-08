-- Run by scripts/db-migrate.mjs after every migration, so tables added later are covered too.
--  * Row Level Security on every table, with a row rule only for the app's own login (arex_meta_management_app).
--  * Supabase's Data API roles (anon, authenticated, service_role) get nothing: their keys open no table.
--  * arex_meta_management_app may only read and write rows: no creating, changing or dropping tables. Its password is set with
--    `npm run db:app-login`, never stored in the repository.
-- Turn the Data API off in Supabase too (Project Settings → Data API).
DO $$
DECLARE
  t record; api_role text; s text;
  schemas text[] := ARRAY['accounts', 'sign_in', 'enquiries', 'shop', 'meta_ads', 'org', 'sales', 'audience'];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'arex_meta_management_app') THEN
    CREATE ROLE arex_meta_management_app NOLOGIN;
  END IF;
  EXECUTE format('ALTER ROLE arex_meta_management_app SET search_path TO %s, public', array_to_string(schemas, ', '));

  FOREACH s IN ARRAY schemas LOOP
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO arex_meta_management_app', s);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA %I TO arex_meta_management_app', s);
    EXECUTE format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA %I TO arex_meta_management_app', s);
    -- Functions can be run by everyone unless that is taken away: only the app may run them.
    EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA %I FROM PUBLIC', s);
    EXECUTE format('GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA %I TO arex_meta_management_app', s);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC', s);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO arex_meta_management_app', s);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT USAGE, SELECT ON SEQUENCES TO arex_meta_management_app', s);
    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
        EXECUTE format('REVOKE ALL ON SCHEMA %I FROM %I', s, api_role);
        EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA %I FROM %I', s, api_role);
        EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA %I FROM %I', s, api_role);
        EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA %I FROM %I', s, api_role);
        EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I REVOKE ALL ON TABLES FROM %I', s, api_role);
        EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I REVOKE ALL ON SEQUENCES FROM %I', s, api_role);
      END IF;
    END LOOP;
  END LOOP;

  FOR t IN SELECT schemaname, tablename FROM pg_tables WHERE schemaname = ANY (schemas) LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', t.schemaname, t.tablename);
    EXECUTE format('DROP POLICY IF EXISTS app_rows ON %I.%I', t.schemaname, t.tablename);
    EXECUTE format('CREATE POLICY app_rows ON %I.%I FOR ALL TO arex_meta_management_app USING (true) WITH CHECK (true)', t.schemaname, t.tablename);
  END LOOP;
END $$;
