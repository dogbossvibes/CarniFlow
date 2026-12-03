-- ============================================================================
-- 20261206120000_community_report_notify.sql
-- Community: Push-Mitteilung an das ANYVO-Team, sobald eine neue Meldung
-- (community_reports, PR #380) eingeht.
--
-- Weg: der bestehende Gruppen-Versand (Ausgang group_notify_outbox, Job
-- «anyvo-group-notify-v1» jede Minute an den Expo-Push-Dienst). Keine neue
-- Edge Function, kein neuer Anbieter, keine Kosten.
--
-- Rein additiv:
--   * Neue Tabelle community_report_notify_recipients: wer die Mitteilung bekommt.
--     Nur service_role (SQL-Editor im Dashboard) kann sie lesen und pflegen.
--     Eintragen:  insert into public.community_report_notify_recipients(user_id) values ('<uuid>');
--     Austragen:  delete from public.community_report_notify_recipients where user_id = '<uuid>';
--     Ohne Eintrag wird nichts verschickt.
--   * group_notify_outbox.kind erlaubt zusätzlich community_report.
--   * Auslöser nach jeder neuen Meldung: eine Zeile im Ausgang je Empfänger mit
--     Push-Token (nicht an die meldende Person selbst).
--
-- Inhalt der Mitteilung: nur «Neue Meldung in ANYVO» und der Grund. Keine Namen,
-- kein Nachrichtentext, keine IDs (auch nicht in data), damit auf dem
-- Sperrbildschirm nichts Persönliches erscheint.
-- Eine Mitteilung verhindert nie eine Meldung (Fehler werden verschluckt).
--
-- Datenwirkung: keine bestehende Zeile wird geändert oder gelöscht.
-- Anwendung: zuerst Staging; Production NUR mit ausdrücklicher Freigabe.
-- ============================================================================

set check_function_bodies = off;

-- 1) Empfänger
create table if not exists public.community_report_notify_recipients (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.community_report_notify_recipients enable row level security;
revoke all on table public.community_report_notify_recipients from public, anon, authenticated;
grant all on table public.community_report_notify_recipients to service_role;

-- 2) Neue Art im Ausgang (bestehende Arten unverändert)
do $c$
declare r record;
begin
  for r in select c.conname from pg_constraint c where c.conrelid='public.group_notify_outbox'::regclass and c.contype='c'
             and pg_get_constraintdef(c.oid) ilike '%kind%' loop
    execute format('alter table public.group_notify_outbox drop constraint %I', r.conname);
  end loop;
end $c$;
alter table public.group_notify_outbox add constraint group_notify_outbox_kind_check
  check (kind in ('join_request','track_ready','track_searched','training_started','plan_published','plan_changed','plan_lay_turn','community_report'));

-- 3) Auslöser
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

drop trigger if exists community_report_notify on public.community_reports;
create trigger community_report_notify after insert on public.community_reports
  for each row execute function public.community_report_notify();
