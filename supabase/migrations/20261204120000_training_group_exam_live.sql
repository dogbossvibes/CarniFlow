-- ============================================================================
-- 20261204120000_training_group_exam_live.sql
-- Prüfungsplaner live: Änderungen an einer Vereinsprüfung (Ausschreibung, Startliste,
-- Helfer:innen, Ergebnisse, Fährtengelände) lösen ein Signal auf dem privaten Realtime-Kanal
-- «exam:<examId>» aus. Das Signal enthält KEINE Inhalte, nur examId, Bereich, Zeitpunkt und
-- wer geändert hat. Jedes Gerät lädt den Stand danach über die bestehenden Schnittstellen
-- (training_group_exam_v1, …_result_v1, …_ground_v1) mit deren Sichtbarkeitsregeln.
-- Zusätzlich «Presence» auf demselben Kanal: wer gerade im Planer ist.
--
-- Baut auf 20261201120000 (Prüfungen), 20261202120000 (Ergebnisse) und 20261203120000
-- (Gelände) auf.
--
-- Zugriff auf den Kanal (realtime.messages, private Kanäle): nur Mitglieder der Gruppe;
-- Entwürfe nur, wer plant. Nur Lesen (Signale) und Presence; Clients senden keine Broadcasts.
--
-- Robust: Fehlt Realtime (z. B. lokale Datenbank) oder schlägt das Senden fehl, wird das
-- Speichern NICHT verhindert (Signal ist nur ein Hinweis, die Daten sind schon gespeichert).
--
-- Datenwirkung: keine Tabelle, Spalte oder Zeile wird geändert oder gelöscht. Neu sind
-- Funktionen, Trigger (AFTER, ändern nichts) und zwei Policies auf realtime.messages, die
-- ausschliesslich Kanäle «exam:<uuid>» betreffen.
--
-- Anwendung: zuerst Staging; Production NUR mit ausdrücklicher Freigabe (MASTER II).
-- ============================================================================

set check_function_bodies = off;

-- Darf u den Kanal «exam:<uuid>» lesen bzw. dort anwesend sein? Gibt nur true/false zurück.
create or replace function public.training_exam_topic_allowed(p_topic text)
 returns boolean
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare u uuid := auth.uid(); x uuid; v public.training_private_exams;
begin
 if u is null or p_topic is null or p_topic !~ '^exam:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
 x := substr(p_topic, 6)::uuid;
 select * into v from public.training_private_exams where id = x;
 if v.id is null or not public.training_private_member(v.group_id, u) then return false; end if;
 return v.status <> 'draft' or public.training_private_manager(v.group_id, u);
end $function$;

-- Signal senden (best effort, nie Fehler nach aussen).
create or replace function public.training_exam_signal(x uuid, area text)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
 if x is null then return; end if;
 begin
  perform realtime.send(
    jsonb_build_object('examId', x, 'area', area, 'atMs', public.training_private_ms(clock_timestamp()), 'byUserId', auth.uid()),
    'changed', 'exam:' || x::text, true);
 exception when others then
  -- Realtime fehlt oder ist gestört: Speichern geht trotzdem durch.
  null;
 end;
end $function$;

create or replace function public.training_exam_signal_trigger()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare r record := coalesce(new, old);
begin
 if tg_table_name = 'training_private_exams' then perform public.training_exam_signal(r.id, 'exam');
 elsif tg_table_name = 'training_private_exam_grounds' then perform public.training_exam_signal(r.exam_id, 'ground');
 elsif tg_table_name = 'training_private_exam_results' then perform public.training_exam_signal(r.exam_id, 'result');
 else perform public.training_exam_signal(r.exam_id, 'exam');
 end if;
 return null;
end $function$;

reset check_function_bodies;

drop trigger if exists training_exam_signal on public.training_private_exams;
create trigger training_exam_signal after insert or update on public.training_private_exams
 for each row execute function public.training_exam_signal_trigger();
drop trigger if exists training_exam_signal on public.training_private_exam_entries;
create trigger training_exam_signal after insert or update or delete on public.training_private_exam_entries
 for each row execute function public.training_exam_signal_trigger();
drop trigger if exists training_exam_signal on public.training_private_exam_helpers;
create trigger training_exam_signal after insert or update or delete on public.training_private_exam_helpers
 for each row execute function public.training_exam_signal_trigger();
drop trigger if exists training_exam_signal on public.training_private_exam_results;
create trigger training_exam_signal after insert or update on public.training_private_exam_results
 for each row execute function public.training_exam_signal_trigger();
drop trigger if exists training_exam_signal on public.training_private_exam_grounds;
create trigger training_exam_signal after insert or update on public.training_private_exam_grounds
 for each row execute function public.training_exam_signal_trigger();

revoke all on function public.training_exam_signal(uuid, text) from public, anon, authenticated;
grant execute on function public.training_exam_signal(uuid, text) to service_role;
revoke all on function public.training_exam_signal_trigger() from public, anon, authenticated;
grant execute on function public.training_exam_signal_trigger() to service_role;
revoke all on function public.training_exam_topic_allowed(text) from public, anon, authenticated;
grant execute on function public.training_exam_topic_allowed(text) to authenticated;

-- Kanal-Berechtigung (nur wenn Realtime vorhanden ist).
do $do$
begin
 if to_regclass('realtime.messages') is null then
  raise notice 'realtime.messages fehlt: Kanal-Policies übersprungen (Signale bleiben aus).';
  return;
 end if;
 execute 'drop policy if exists anyvo_exam_topic_read on realtime.messages';
 execute $p$create policy anyvo_exam_topic_read on realtime.messages for select to authenticated
   using (realtime.topic() like 'exam:%' and realtime.messages.extension in ('broadcast','presence')
          and public.training_exam_topic_allowed(realtime.topic()))$p$;
 execute 'drop policy if exists anyvo_exam_topic_presence on realtime.messages';
 execute $p$create policy anyvo_exam_topic_presence on realtime.messages for insert to authenticated
   with check (realtime.topic() like 'exam:%' and realtime.messages.extension = 'presence'
               and public.training_exam_topic_allowed(realtime.topic()))$p$;
end $do$;
