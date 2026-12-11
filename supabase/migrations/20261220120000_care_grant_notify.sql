-- ============================================================================
-- 20261220120000_care_grant_notify.sql
-- Betreuung: Push-Mitteilung an die Betreuungsperson, sobald die Besitzerin
-- oder der Besitzer eine Betreuung startet (Freigabe mit Steckbrief-Recht).
-- Mockup betreuung-trainer-ablauf/betreuung.png, Freigabe der Nutzerin 2026-12-11.
--
-- Weg: der bestehende Gruppen-Versand (Ausgang group_notify_outbox, Job
-- «anyvo-group-notify-v1» jede Minute an den Expo-Push-Dienst). Keine neue
-- Edge Function, kein neuer Anbieter.
--
-- Rein additiv:
--   * group_notify_outbox.kind erlaubt zusätzlich 'care_grant'.
--     Alle bisherigen Arten bleiben erhalten (aus Liste, Bestand und Constraint gelesen).
--   * Auslöser nach jeder neuen Freigabe mit can_view_care_profile = true:
--     eine Zeile im Ausgang für die Betreuungsperson, nur wenn sie einen
--     Push-Token hat und nicht selbst die Besitzerin ist.
--
-- Inhalt: Hundename und Zeitraum. Keine Namen von Personen, keine IDs in data
-- (Tippen öffnet «Geteilte Hunde»), damit auf dem Sperrbildschirm wenig steht.
-- Eine Mitteilung verhindert nie eine Freigabe (Fehler werden verschluckt).
--
-- Datenwirkung: keine bestehende Zeile wird geändert oder gelöscht.
-- Reihenfolge: nach 20261218120000_plan_signups.sql (letzte Arten-Liste) und
-- 20261130120000_dog_care_sharing.sql (Spalte can_view_care_profile).
-- Anwendung: zuerst Staging; Production NUR mit ausdrücklicher Freigabe.
-- ============================================================================

begin;

set check_function_bodies = off;

-- 1) Neue Art im Ausgang (bestehende Arten unverändert)
do $c$
declare r record; kinds text[];
begin
  select array_agg(distinct k) into kinds from (
    select unnest(array['join_request','track_ready','track_searched','training_started',
                        'plan_published','plan_changed','plan_lay_turn','community_report','group_chat',
                        'share_paws','group_announcement','umfrage','plan_reminder','plan_batch','plan_signup',
                        'care_grant']) k
    union select distinct kind from public.group_notify_outbox
    union select (regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g'))[1]
      from pg_constraint c where c.conrelid = 'public.group_notify_outbox'::regclass and c.contype = 'c'
        and pg_get_constraintdef(c.oid) ilike '%kind%'
    -- Auch die Array-Schreibweise '{a,b}'::text[] (so legen 20261215130000 ff. den Constraint an).
    union select unnest(string_to_array(substring(pg_get_constraintdef(c.oid) from '''\{([a-z_,]*)\}'''), ','))
      from pg_constraint c where c.conrelid = 'public.group_notify_outbox'::regclass and c.contype = 'c'
        and pg_get_constraintdef(c.oid) ilike '%kind%'
  ) x where k is not null and k <> '';
  for r in select c.conname from pg_constraint c where c.conrelid='public.group_notify_outbox'::regclass and c.contype='c'
             and pg_get_constraintdef(c.oid) ilike '%kind%' loop
    execute format('alter table public.group_notify_outbox drop constraint %I', r.conname);
  end loop;
  execute format('alter table public.group_notify_outbox add constraint group_notify_outbox_kind_check check (kind = any (%L::text[]))', kinds);
end $c$;

-- 2) Auslöser
create or replace function public.care_grant_notify()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  dog_name text;
  period text;
begin
  if not new.can_view_care_profile or new.revoked_at is not null
     or new.grantee_user_id is null or new.grantee_user_id = new.owner_id then
    return null;
  end if;
  if new.expires_at is not null and new.expires_at <= clock_timestamp() then
    return null;
  end if;
  select d.name into dog_name from public.dogs d where d.id = new.dog_id;
  if dog_name is null or btrim(dog_name) = '' then dog_name := 'Ein Hund'; end if;
  period := case
    when new.expires_at is null then 'ab ' || to_char(new.starts_at at time zone 'Europe/Zurich', 'DD.MM.')
    else to_char(new.starts_at at time zone 'Europe/Zurich', 'DD.MM.') || ' bis '
         || to_char(new.expires_at at time zone 'Europe/Zurich', 'DD.MM.') end;
  insert into public.group_notify_outbox(user_id,kind,title,body,data)
   select new.grantee_user_id, 'care_grant', 'Betreuung in ANYVO',
          left(dog_name, 60) || ' ist dir anvertraut (' || period || '). Steckbrief und Notfallinfos in ANYVO.',
          jsonb_build_object('type','care_grant')
   from public.profiles p
   where p.id = new.grantee_user_id and p.push_token is not null;
  return null;
-- Eine Mitteilung darf nie eine Freigabe verhindern.
exception when others then return null;
end $function$;
revoke all on function public.care_grant_notify() from public, anon, authenticated;

drop trigger if exists care_grant_notify on public.dog_health_access_grants;
create trigger care_grant_notify after insert on public.dog_health_access_grants
  for each row execute function public.care_grant_notify();

commit;
