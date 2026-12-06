-- Local-only stand-in for the parts of Supabase that schema.sql relies on.
-- Real Supabase already has all of this; never run this file there.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null,
  password text not null  -- plain text is fine here: local test data only
);

-- Same behaviour as Supabase's auth.uid() / auth.jwt(): read the JWT claims PostgREST puts in the session
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid
$$;

grant usage on schema auth, public to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;

-- Supabase gives these roles full rights on anything new in "public" by default.
-- schema.sql has to take them away again, so the tests copy this default.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
