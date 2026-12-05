-- LOCAL ONLY: leere Postgres-Datenbank (kein Supabase nötig), alles in einer
-- Wegwerf-Datenbank. Prüft 20261212120000_contact_read_heat_goals_commands.sql.
-- Ablauf: psql -f dieser Teil (Stub-Schema) → 20261006180000_heat_cycle_schema_restore.sql
-- → 20261212120000_… → contact_read_heat_goals_commands_cases.sql
-- NIE gegen Staging oder Production ausführen.
\set ON_ERROR_STOP on
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema auth to authenticated, anon;
grant usage on schema public to authenticated, anon;
create table public.dogs(id uuid primary key default gen_random_uuid(), owner_id uuid references auth.users(id), name text);
create table public.connections(id uuid primary key default gen_random_uuid(), owner_user_id uuid, connected_user_id uuid, status text, connection_type text not null default 'trainer_client');
create table public.connection_permissions(connection_id uuid primary key references public.connections(id), view_dogs boolean default false, view_health boolean default false);
create table public.dog_goals(id uuid primary key default gen_random_uuid(), owner_id uuid, dog_id uuid, title text);
alter table public.dog_goals enable row level security;
create policy dog_goals_select on public.dog_goals for select using (owner_id = auth.uid() or exists (select 1 from public.connections c where c.owner_user_id = dog_goals.owner_id and c.connected_user_id = auth.uid() and c.status='accepted'));
-- dog_commands bewusst nicht angelegt (Skip-Pfad prüfen)
