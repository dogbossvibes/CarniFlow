-- ============================================================================
-- 20261210120000_community_foundation.sql
-- Community Spec 7, PR G1: Grundlage für Fortschritt teilen, Pinnwand und
-- offene Community (docs/specs/phase2/07-community-funktionen.md).
--
-- Rein additiv:
--   1. community_switches: Notbremse pro Funktion ('shares', 'board', 'public').
--      Kein Eintrag oder unbekannte Funktion = aus (fail-closed). Start:
--      shares und board an (ohne App-Code wirkungslos), public aus.
--      Umschalten im SQL-Editor (service_role):
--        update public.community_switches set enabled = false where feature = 'shares';
--   2. community_reports: neue Quellen 'share', 'board_post', 'public_post',
--      'public_answer', neuer Grund 'illegal' (rechtswidrig, DSA Art. 16) und
--      Spalte content_id. Alle bisher erlaubten und vorhandenen Werte bleiben
--      erlaubt. Die bestehenden Meldefunktionen bleiben unverändert und nehmen
--      'illegal' noch nicht an; das kommt mit den Funktionen der späteren PRs.
--   3. community_report_notify(): Grund 'illegal' heisst in der Mitteilung an
--      das Team «Rechtswidrig» statt «Sonstiges». Sonst unverändert.
--   4. community_moderation_actions: Entscheide des Teams mit Grund
--      (DSA Art. 17). Nur service_role; Lesen für Betroffene folgt mit PR C2.
--   5. community_purge(): täglicher Aufräumjob für Community-Inhalte. In G1
--      nur: Entscheide 6 Monate nach dem Entscheid löschen, ausser keep = true
--      (gleich wie Meldungen, #386). Spätere PRs erweitern dieselbe Funktion
--      um zurückgezogene/ausgeblendete Inhalte (Regel 5 der Spec).
--
-- Datenwirkung: Keine bestehende Zeile wird geändert oder gelöscht. Chats,
-- Nachrichten, Meldungen, Kontakte, Hunde- und Trainingsdaten bleiben unberührt.
-- Job: täglich 03:41 UTC (nur mit pg_cron).
-- Anwendung: zuerst Staging; Production NUR mit ausdrücklicher Freigabe und
-- erst nach 20261206140000_group_chat.sql.
-- ============================================================================

set check_function_bodies = off;

-- 1) Notbremse ----------------------------------------------------------------
create table if not exists public.community_switches (
  feature    text primary key check (feature in ('shares', 'board', 'public')),
  enabled    boolean not null default false,
  note       text check (note is null or length(note) <= 500),
  updated_at timestamptz not null default now()
);
alter table public.community_switches enable row level security;
revoke all on table public.community_switches from public, anon, authenticated;
grant all on table public.community_switches to service_role;

insert into public.community_switches (feature, enabled) values
  ('shares', true), ('board', true), ('public', false)
on conflict (feature) do nothing;

create or replace function public.community_switches_touch()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
 new.updated_at := now();
 return new;
end $function$;
revoke all on function public.community_switches_touch() from public, anon, authenticated;

drop trigger if exists community_switches_touch on public.community_switches;
create trigger community_switches_touch before update on public.community_switches
  for each row execute function public.community_switches_touch();

-- Für Schreibfunktionen der späteren PRs (nicht direkt aus der App).
create or replace function public.community_switch_enabled(p_feature text)
 returns boolean
 language sql
 stable
 security definer
 set search_path to ''
as $function$
 select coalesce((select s.enabled from public.community_switches s where s.feature = p_feature), false);
$function$;
revoke all on function public.community_switch_enabled(text) from public, anon, authenticated;

-- Für die App: welche Funktionen sind an? Nur für angemeldete Konten.
create or replace function public.community_switches_get()
 returns jsonb
 language sql
 stable
 security definer
 set search_path to ''
as $function$
 select jsonb_build_object(
   'shares', public.community_switch_enabled('shares'),
   'board',  public.community_switch_enabled('board'),
   'public', public.community_switch_enabled('public'));
$function$;
revoke all on function public.community_switches_get() from public, anon, authenticated;
grant execute on function public.community_switches_get() to authenticated;

-- 2) Meldungen: neue Quellen, neuer Grund, content_id -------------------------
alter table public.community_reports add column if not exists content_id uuid;
create index if not exists community_reports_content_idx
  on public.community_reports (source, content_id) where content_id is not null;

do $c$
declare r record; v_sources text[]; v_reasons text[];
begin
  select array_agg(distinct k) into v_sources from (
    select unnest(array['chat_message','contact','profile','group_message',
                        'share','board_post','public_post','public_answer']) k
    union select distinct source from public.community_reports
  ) x;
  select array_agg(distinct k) into v_reasons from (
    select unnest(array['harassment','spam','inappropriate','animal_welfare','other','illegal']) k
    union select distinct reason from public.community_reports
  ) x;

  for r in select c.conname from pg_constraint c
            where c.conrelid = 'public.community_reports'::regclass and c.contype = 'c'
              and (pg_get_constraintdef(c.oid) ilike '%source%' or pg_get_constraintdef(c.oid) ilike '%reason%')
              and pg_get_constraintdef(c.oid) not ilike '%length(note)%' loop
    execute format('alter table public.community_reports drop constraint %I', r.conname);
  end loop;

  execute format('alter table public.community_reports add constraint community_reports_source_check check (source = any (%L::text[]))', v_sources);
  execute format('alter table public.community_reports add constraint community_reports_reason_check check (reason = any (%L::text[]))', v_reasons);
end $c$;

-- 3) Mitteilung an das Team: Grund 'illegal' ---------------------------------
create or replace function public.community_report_notify()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare reason_text text;
begin
 reason_text := case new.reason
   when 'harassment' then 'Belästigung'
   when 'spam' then 'Spam'
   when 'inappropriate' then 'Unangemessener Inhalt'
   when 'animal_welfare' then 'Tierschutz'
   when 'illegal' then 'Rechtswidrig'
   else 'Sonstiges' end;
 insert into public.group_notify_outbox(user_id,kind,title,body,data)
  select r.user_id,'community_report','Neue Meldung in ANYVO','Grund: '||reason_text||'. Bitte im Dashboard prüfen.',
         jsonb_build_object('type','community_report')
  from public.community_report_notify_recipients r
  join public.profiles p on p.id=r.user_id and p.push_token is not null
  where r.user_id is distinct from new.reporter_id;
 return null;
-- Eine Mitteilung darf nie eine Meldung verhindern.
exception when others then return null;
end $function$;
revoke all on function public.community_report_notify() from public, anon, authenticated;

-- 4) Entscheide des Teams -----------------------------------------------------
create table if not exists public.community_moderation_actions (
  id             uuid primary key default gen_random_uuid(),
  content_type   text not null check (content_type in ('share','board_post','public_post','public_answer','account')),
  content_id     uuid,
  target_user_id uuid references auth.users(id) on delete set null,
  action         text not null check (action in ('hide','restore','mute','ban','unban')),
  reason_code    text not null check (reason_code in ('harassment','spam','inappropriate','animal_welfare','illegal','rules','other','no_violation')),
  explanation    text check (explanation is null or length(explanation) <= 1000),
  automated      boolean not null default false,
  report_id      uuid references public.community_reports(id) on delete set null,
  keep           boolean not null default false,
  created_by     uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  constraint community_moderation_actions_content_check
    check ((content_type = 'account') = (content_id is null))
);
create index if not exists community_moderation_actions_target_idx
  on public.community_moderation_actions (target_user_id, created_at desc);
create index if not exists community_moderation_actions_content_idx
  on public.community_moderation_actions (content_type, content_id, created_at desc);
create index if not exists community_moderation_actions_retention_idx
  on public.community_moderation_actions (created_at) where not keep;

alter table public.community_moderation_actions enable row level security;
revoke all on table public.community_moderation_actions from public, anon, authenticated;
grant all on table public.community_moderation_actions to service_role;

-- 5) Aufräumen ----------------------------------------------------------------
create or replace function public.community_purge()
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
 set lock_timeout to '1s'
as $function$
declare actions_removed integer;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('anyvo-community-purge-v1',0)) then
  return jsonb_build_object('skipped',true);
 end if;

 delete from public.community_moderation_actions
  where not keep
    and created_at < now() - interval '6 months';
 get diagnostics actions_removed = row_count;

 return jsonb_build_object('actions_removed',actions_removed);
end $function$;
revoke all on function public.community_purge() from public, anon, authenticated;
grant execute on function public.community_purge() to service_role;

do $cron$
begin
  if to_regclass('cron.job') is null then
    raise notice 'pg_cron fehlt: Aufräumjob für Community nicht angelegt';
    return;
  end if;
  if not exists (select 1 from cron.job where jobname = 'anyvo-community-purge-v1') then
    perform cron.schedule('anyvo-community-purge-v1', '41 3 * * *',
      $job$set statement_timeout='30s'; select public.community_purge();$job$);
  end if;
end
$cron$;

reset check_function_bodies;
