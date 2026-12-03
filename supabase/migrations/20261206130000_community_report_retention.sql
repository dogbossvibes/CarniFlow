-- ============================================================================
-- 20261206130000_community_report_retention.sql
-- Community: Speicherdauer für Meldungen (community_reports, PR #380).
-- Entscheid der Nutzerin vom 2026-12-03: 1 Monat für den Inhalt, 6 Monate für
-- den Eintrag, mit der Ausnahme «aufbewahren» für ernste Fälle.
--
-- Regeln (Frist zählt ab Abschluss = resolved_at):
--   * Offene Meldungen (open, in_review) werden nie angefasst.
--   * 1 Monat nach Abschluss: Nachrichtenkopie (context), Notiz (note) sowie
--     chat_id/message_id werden geleert. Grund, Datum, Status und die
--     Konto-Verknüpfungen bleiben.
--   * 6 Monate nach Abschluss: die Meldung wird gelöscht.
--   * keep = true («aufbewahren»): die Meldung bleibt vollständig, bis keep
--     wieder auf false gesetzt wird. Setzen im SQL-Editor (service_role):
--       update public.community_reports set keep = true where id = '<uuid>';
--
-- resolved_at: wird ab jetzt automatisch gesetzt, wenn der Status auf resolved
-- oder dismissed wechselt, und geleert, wenn eine Meldung wieder geöffnet wird.
-- Bereits abgeschlossene Meldungen ohne resolved_at bekommen «jetzt» und damit
-- die volle Frist (nichts wird sofort geleert oder gelöscht).
--
-- Betrifft nur Moderationsdaten in community_reports. Chats, Nachrichten,
-- Kontakte, Hunde- und Trainingsdaten werden nicht berührt.
-- Job: täglich 03:23 UTC (nur mit pg_cron).
-- Anwendung: zuerst Staging; Production NUR mit ausdrücklicher Freigabe und
-- erst nach 20261205120000_community_report_profile.sql.
-- ============================================================================

set check_function_bodies = off;

-- 1) Ausnahme «aufbewahren»
alter table public.community_reports add column if not exists keep boolean not null default false;

-- 2) Abschlusszeit pflegen
create or replace function public.community_reports_set_resolved_at()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
 if new.status in ('resolved','dismissed') then
  if old.status is distinct from new.status or new.resolved_at is null then
   new.resolved_at := coalesce(new.resolved_at, now());
  end if;
 else
  new.resolved_at := null;
 end if;
 return new;
end $function$;
revoke all on function public.community_reports_set_resolved_at() from public, anon, authenticated;

drop trigger if exists community_reports_set_resolved_at on public.community_reports;
create trigger community_reports_set_resolved_at before update of status, resolved_at on public.community_reports
  for each row execute function public.community_reports_set_resolved_at();

-- Bestehende abgeschlossene Meldungen ohne Abschlusszeit: volle Frist ab jetzt.
update public.community_reports set resolved_at = now()
 where status in ('resolved','dismissed') and resolved_at is null;

create index if not exists community_reports_retention_idx
  on public.community_reports (resolved_at) where resolved_at is not null and not keep;

-- 3) Aufräumen
create or replace function public.community_reports_purge()
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
 set lock_timeout to '1s'
as $function$
declare cleared integer; removed integer;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('anyvo-community-reports-purge-v1',0)) then
  return jsonb_build_object('skipped',true);
 end if;

 update public.community_reports
    set context = '[]'::jsonb, note = null, chat_id = null, message_id = null
  where not keep
    and status in ('resolved','dismissed')
    and resolved_at < now() - interval '1 month'
    and (context <> '[]'::jsonb or note is not null or chat_id is not null or message_id is not null);
 get diagnostics cleared = row_count;

 delete from public.community_reports
  where not keep
    and status in ('resolved','dismissed')
    and resolved_at < now() - interval '6 months';
 get diagnostics removed = row_count;

 return jsonb_build_object('cleared',cleared,'removed',removed);
end $function$;
revoke all on function public.community_reports_purge() from public, anon, authenticated;
grant execute on function public.community_reports_purge() to service_role;

-- 4) Job täglich (nur mit pg_cron; bestehende Jobs bleiben unverändert)
do $cron$
begin
  if to_regclass('cron.job') is null then
    raise notice 'pg_cron fehlt: Aufräumjob für Meldungen nicht angelegt';
    return;
  end if;
  if not exists (select 1 from cron.job where jobname = 'anyvo-community-reports-purge-v1') then
    perform cron.schedule('anyvo-community-reports-purge-v1', '23 3 * * *',
      $job$set statement_timeout='30s'; select public.community_reports_purge();$job$);
  end if;
end
$cron$;

reset check_function_bodies;
