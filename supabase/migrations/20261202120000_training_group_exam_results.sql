-- ============================================================================
-- 20261202120000_training_group_exam_results.sql
-- Prüfungsplaner, Teil 3 (Konzept pruefungsplaner/konzept.md): Ergebnis der Vereinsprüfung.
-- Die Leitung trägt je Anmeldung das Ergebnis ein (Abteilungen mit Punkten, bestanden,
-- Bewertung, Platz). Das Mitglied bestätigt («Ins Prüfungsbuch übernehmen») oder meldet
-- «Stimmt nicht». Ins Prüfungsbuch (public.dog_exam_results) schreibt NUR die App des
-- Mitglieds über den bestehenden Speicherweg; diese Migration berührt das Prüfungsbuch nicht.
--
-- Baut auf 20261201120000_training_group_exams.sql auf. Muster wie dort: Tabelle für die App
-- gesperrt (RLS ohne Policies, keine Rechte); Zugriff NUR über
-- public.training_group_exam_result_v1(action, request) (security definer, search_path '').
--
-- Rechte:
--   * Eintragen/Ändern: Inhaber:in oder Organisator:in (training_private_manager) mit ACTIVE
--     über gd_active (erkennt Vereinsplätze), solange die Prüfung ausgeschrieben oder
--     abgeschlossen ist und die Anmeldung aktiv ist.
--   * Sehen: wer plant sieht alle Ergebnisse der Prüfung; ein Mitglied nur die eigenen.
--     Andere Mitglieder sehen keine Punkte.
--   * Bestätigen/«Stimmt nicht»: nur die Person der Anmeldung, solange sie Mitglied ist.
-- Ändert die Leitung ein Ergebnis, wartet es wieder auf Bestätigung.
--
-- Datenwirkung: nur eine neue Tabelle und neue Funktionen. Keine bestehende Tabelle,
-- Policy oder Funktion wird geändert; nichts wird gelöscht. Anmeldung gelöscht (Konto weg)
-- → Ergebnis mit (on delete cascade). Zurückziehen löscht nichts; das Ergebnis bleibt.
--
-- Anwendung: zuerst Staging; Production NUR mit ausdrücklicher Freigabe (MASTER II).
-- ============================================================================

set check_function_bodies = off;

-- 1) Tabelle
create table if not exists public.training_private_exam_results (
  entry_id uuid not null,
  exam_id uuid not null,
  entered_by uuid,
  sections jsonb not null,
  total_points numeric,
  max_points numeric,
  rating text,
  passed boolean,
  placement integer,
  notes text,
  state text not null default 'pending',
  responded_at timestamp with time zone,
  created_at timestamp with time zone not null default clock_timestamp(),
  updated_at timestamp with time zone not null default clock_timestamp(),
  constraint training_private_exam_results_pkey primary key (entry_id),
  constraint training_private_exam_results_sections_check check (jsonb_typeof(sections) = 'array' and jsonb_array_length(sections) <= 12),
  constraint training_private_exam_results_total_check check (total_points is null or total_points between 0 and 99999),
  constraint training_private_exam_results_max_check check (max_points is null or max_points between 0 and 99999),
  constraint training_private_exam_results_rating_check check (rating is null or length(rating) between 1 and 30),
  constraint training_private_exam_results_placement_check check (placement is null or placement between 1 and 10000),
  constraint training_private_exam_results_notes_check check (notes is null or length(notes) between 1 and 500),
  constraint training_private_exam_results_state_check check (state in ('pending', 'accepted', 'declined')),
  constraint training_private_exam_results_entry_id_fkey foreign key (entry_id) references public.training_private_exam_entries(id) on delete cascade,
  constraint training_private_exam_results_exam_id_fkey foreign key (exam_id) references public.training_private_exams(id) on delete cascade,
  constraint training_private_exam_results_entered_by_fkey foreign key (entered_by) references auth.users(id) on delete set null
);
create index if not exists training_private_exam_results_exam on public.training_private_exam_results using btree (exam_id);
alter table public.training_private_exam_results enable row level security;

revoke all on table public.training_private_exam_results from public, anon, authenticated;
grant all on table public.training_private_exam_results to service_role;

-- 2) Ausgabe
create or replace function public.training_private_exam_result_json(x uuid)
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
 select jsonb_build_object(
   'entryId', r.entry_id, 'examId', r.exam_id, 'enteredByUserId', r.entered_by, 'sections', r.sections,
   'totalPoints', r.total_points, 'maxPoints', r.max_points, 'rating', r.rating, 'passed', r.passed,
   'placement', r.placement, 'notes', r.notes, 'state', r.state,
   'respondedAtMs', public.training_private_ms(r.responded_at), 'updatedAtMs', public.training_private_ms(r.updated_at))
 from public.training_private_exam_results r where r.entry_id=x
$function$;

-- 3) Eingaben: Abteilungen wie im Prüfungsbuch (key, label, points, maxPoints, passed)
create or replace function public.training_private_exam_sections(r jsonb)
 returns jsonb
 language plpgsql
 stable
 set search_path to ''
as $function$
declare a jsonb; out jsonb := '[]'::jsonb; k text; keys text[] := array[]::text[];
begin
 if jsonb_typeof(r) is distinct from 'array' or jsonb_array_length(r) > 12 then
  raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
 for a in select * from jsonb_array_elements(r) loop
  if jsonb_typeof(a) <> 'object' or exists(select 1 from jsonb_object_keys(a) o where o not in ('key','label','points','maxPoints','passed')) then
   raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
  k := public.training_private_text(a, 'key', 10);
  if k = any(keys) then raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
  keys := keys || k;
  if a ? 'passed' and a->'passed' <> 'null'::jsonb and jsonb_typeof(a->'passed') <> 'boolean' then
   raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
  out := out || jsonb_build_array(jsonb_build_object(
    'key', k,
    'label', public.training_private_text(a, 'label', 80),
    'points', case when a->'points' is null or a->'points'='null'::jsonb then null else public.training_private_number(a, 'points', 0, 99999, false) end,
    'maxPoints', case when a->'maxPoints' is null or a->'maxPoints'='null'::jsonb then null else public.training_private_number(a, 'maxPoints', 0, 99999, false) end,
    'passed', case when a->'passed' is null or a->'passed'='null'::jsonb then null else (a->>'passed')::boolean end));
  if (out->-1->>'points') is not null and (out->-1->>'maxPoints') is not null and (out->-1->>'points')::numeric > (out->-1->>'maxPoints')::numeric then
   raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
 end loop;
 return out;
end $function$;

-- 4) Die eine Schnittstelle
create or replace function public.training_group_exam_result_v1(p_action text, p_request jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
 set lock_timeout to '3s'
as $function$
declare
  u uuid := auth.uid(); x uuid; e uuid; body jsonb;
  v public.training_private_exams; en public.training_private_exam_entries; old public.training_private_exam_results;
  secs jsonb; tot numeric; mx numeric; rat text; pas boolean; plc integer; nts text; resp text; mgr boolean;
begin
 if u is null then raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;
 case p_action

 when 'list' then
  perform public.training_private_plan_keys(p_request, array['examId'], array[]::text[]);
  x := public.training_private_uuid(p_request, 'examId');
  select * into v from public.training_private_exams where id=x;
  if v.id is null or not public.training_private_member(v.group_id, u) then raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;
  mgr := public.training_private_manager(v.group_id, u);
  if v.status='draft' and not mgr then raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;
  body := jsonb_build_object('examId', x, 'canEnter', mgr,
   'results', coalesce((select jsonb_agg(public.training_private_exam_result_json(r.entry_id) order by r.created_at, r.entry_id)
     from public.training_private_exam_results r join public.training_private_exam_entries en2 on en2.id=r.entry_id
     where r.exam_id=x and en2.withdrawn_at is null and (mgr or en2.handler_id=u)), '[]'::jsonb));

 when 'set' then
  perform public.training_private_plan_keys(p_request, array['examId','entryId','sections'],
    array['totalPoints','maxPoints','rating','passed','placement','notes']);
  x := public.training_private_uuid(p_request, 'examId'); e := public.training_private_uuid(p_request, 'entryId');
  secs := public.training_private_exam_sections(p_request->'sections');
  tot := case when p_request->'totalPoints' is null or p_request->'totalPoints'='null'::jsonb then null else public.training_private_number(p_request, 'totalPoints', 0, 99999, false) end;
  mx := case when p_request->'maxPoints' is null or p_request->'maxPoints'='null'::jsonb then null else public.training_private_number(p_request, 'maxPoints', 0, 99999, false) end;
  if tot is not null and mx is not null and tot > mx then raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
  rat := case when p_request->'rating' is null or p_request->'rating'='null'::jsonb then null else public.training_private_text(p_request, 'rating', 30) end;
  if p_request ? 'passed' and p_request->'passed' <> 'null'::jsonb and jsonb_typeof(p_request->'passed') <> 'boolean' then
   raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
  pas := case when p_request->'passed' is null or p_request->'passed'='null'::jsonb then null else (p_request->>'passed')::boolean end;
  plc := case when p_request->'placement' is null or p_request->'placement'='null'::jsonb then null else public.training_private_number(p_request, 'placement', 1, 10000, true)::integer end;
  nts := case when p_request->'notes' is null or p_request->'notes'='null'::jsonb then null else public.training_private_text(p_request, 'notes', 500) end;
  -- Ohne Gesamt: Summe der Abteilungen mit Punkten (wie im Prüfungsbuch).
  if tot is null then select sum((s->>'points')::numeric) into tot from jsonb_array_elements(secs) s where s->>'points' is not null; end if;
  if mx is null and jsonb_array_length(secs) > 0 and not exists(select 1 from jsonb_array_elements(secs) s where s->>'maxPoints' is null) then
   select sum((s->>'maxPoints')::numeric) into mx from jsonb_array_elements(secs) s; end if;
  if tot is not null and mx is not null and tot > mx then raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
  select * into v from public.training_private_exams where id=x;
  if v.id is null or not public.training_private_manager(v.group_id, u) then raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;
  perform public.gd_active();
  perform public.training_private_lock_group(v.group_id);
  select * into v from public.training_private_exams where id=x for update;
  if v.status not in ('published','done') then raise exception using errcode='P0001', message='GROUP_CONFLICT'; end if;
  select * into en from public.training_private_exam_entries where id=e and exam_id=x and withdrawn_at is null for update;
  if en.id is null then raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;
  select * into old from public.training_private_exam_results where entry_id=e for update;
  if old.entry_id is null then
   insert into public.training_private_exam_results(entry_id, exam_id, entered_by, sections, total_points, max_points, rating, passed, placement, notes)
    values (e, x, u, secs, tot, mx, rat, pas, plc, nts);
  elsif old.sections is distinct from secs or old.total_points is distinct from tot or old.max_points is distinct from mx
     or old.rating is distinct from rat or old.passed is distinct from pas or old.placement is distinct from plc or old.notes is distinct from nts then
   -- Geändert: wartet wieder auf Bestätigung. Gleiche Werte erneut gesendet → keine Änderung.
   update public.training_private_exam_results set entered_by=u, sections=secs, total_points=tot, max_points=mx, rating=rat, passed=pas,
     placement=plc, notes=nts, state='pending', responded_at=null, updated_at=clock_timestamp() where entry_id=e;
  end if;
  body := jsonb_build_object('result', public.training_private_exam_result_json(e));

 when 'respond' then
  perform public.training_private_plan_keys(p_request, array['examId','entryId','response'], array[]::text[]);
  x := public.training_private_uuid(p_request, 'examId'); e := public.training_private_uuid(p_request, 'entryId');
  resp := public.training_private_text(p_request, 'response', 10);
  if resp not in ('accept','decline') then raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
  select * into v from public.training_private_exams where id=x;
  if v.id is null or not public.training_private_member(v.group_id, u) then raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;
  perform public.training_private_lock_group(v.group_id);
  select * into en from public.training_private_exam_entries where id=e and exam_id=x and withdrawn_at is null;
  if en.id is null or en.handler_id<>u then raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;   -- nur die eigene Anmeldung
  select * into old from public.training_private_exam_results where entry_id=e for update;
  if old.entry_id is null then raise exception using errcode='P0001', message='GROUP_CONFLICT'; end if;
  if old.state is distinct from (case resp when 'accept' then 'accepted' else 'declined' end) then
   update public.training_private_exam_results set state=case resp when 'accept' then 'accepted' else 'declined' end,
     responded_at=clock_timestamp(), updated_at=clock_timestamp() where entry_id=e;
  end if;
  body := jsonb_build_object('result', public.training_private_exam_result_json(e));

 else raise exception using errcode='22023', message='GROUP_INVALID_REQUEST';
 end case;
 return jsonb_build_object('version', 1, 'serverNowMs', public.training_private_ms(clock_timestamp())) || body;
end $function$;

reset check_function_bodies;

-- 5) Rechte: Hilfsfunktionen nur intern, die Schnittstelle nur für angemeldete Personen.
revoke all on function public.training_private_exam_result_json(uuid) from public, anon, authenticated;
grant execute on function public.training_private_exam_result_json(uuid) to service_role;
revoke all on function public.training_private_exam_sections(jsonb) from public, anon, authenticated;
grant execute on function public.training_private_exam_sections(jsonb) to service_role;
revoke all on function public.training_group_exam_result_v1(text, jsonb) from public, anon, authenticated;
grant execute on function public.training_group_exam_result_v1(text, jsonb) to authenticated;
