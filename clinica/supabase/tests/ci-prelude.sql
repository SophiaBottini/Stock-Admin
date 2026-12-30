-- Solo para las pruebas automáticas (GitHub Actions). NO se corre en Supabase.
-- La imagen supabase/postgres trae la base pero no el servicio de archivos (storage)
-- ni las versiones nuevas de auth.jwt(): acá se crean versiones mínimas para poder probar.
-- Se corre como supabase_admin (el administrador de esa imagen).
create schema if not exists storage;
create table if not exists storage.buckets (
  id text primary key, name text not null, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[], owner uuid, created_at timestamptz default now(), updated_at timestamptz default now());
create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text,
  owner uuid, metadata jsonb, created_at timestamptz default now(), updated_at timestamptz default now());
alter table storage.objects enable row level security;
-- En Supabase el SQL Editor corre como postgres y puede crear políticas sobre storage.objects
grant usage, create on schema storage to postgres;
alter table storage.buckets owner to postgres;
alter table storage.objects owner to postgres;
create or replace function storage.foldername(name text) returns text[] language sql immutable as
  $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
do $$ begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'auth' and p.proname = 'jwt') then
    execute 'create function auth.jwt() returns jsonb language sql stable as '
      || quote_literal('select coalesce(nullif(current_setting(''request.jwt.claim'', true), ''''), nullif(current_setting(''request.jwt.claims'', true), ''''))::jsonb');
    execute 'grant execute on function auth.jwt() to anon, authenticated, service_role';
  end if;
end $$;
-- Permisos que Supabase da por defecto en el esquema public (la seguridad real la ponen las políticas RLS)
grant usage on schema public to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;
