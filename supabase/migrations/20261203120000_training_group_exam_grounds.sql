-- ============================================================================
-- 20261203120000_training_group_exam_grounds.sql
-- Prüfungsplaner, Fährtengelände-Planer (Konzept pruefungsplaner/konzept.md, Mockup
-- mockup-faehrtengelaende.png): Die Leitung zeichnet die Fläche einer Vereinsprüfung,
-- teilt sie in Felder und teilt jedem Feld eine Anmeldung, eine Leger:in und Uhrzeiten zu.
--
-- Baut auf 20261201120000_training_group_exams.sql auf. Muster wie dort: Tabelle für die App
-- gesperrt (RLS ohne Policies, keine Rechte); Zugriff NUR über
-- public.training_group_exam_ground_v1(action, request) (security definer, search_path '').
--
-- Sichtbarkeit (Vereinsdaten, siehe Konzept «Grenzen»):
--   * Wer plant (Inhaber:in/Organisator:in): ganze Fläche, alle Felder.
--   * Leger:in: nur die Felder, die sie legt (Umriss, Bezeichnung, Uhrzeiten, Notiz, Start,
--     Fährtenskizze, Bodenart/Bewuchs/Gefälle) und die Geländeangaben (Sperrlinien, Zufahrt, Wind).
--   * Hundeführer:in: nur das eigene Feld (Umriss, Bezeichnung, Suchzeit), keine Notiz und
--     NIE die Fährtenskizze (Fairness in der Prüfung).
--   * Alle anderen Mitglieder: nichts ausser «es gibt einen Plan».
--   Gespeichert wird höchstens eine geplante Skizze (Winkel- und Gegenstandspunkte als Vorschlag),
--   nie eine aufgezeichnete Fährte.
-- Speichern: nur wer plant, mit ACTIVE (gd_active), solange die Prüfung Entwurf oder
-- ausgeschrieben ist. Zwei Planende gleichzeitig: Stand-Prüfung über baseUpdatedAtMs.
--
-- Datenwirkung: nur eine neue Tabelle und neue Funktionen. Keine bestehende Tabelle,
-- Policy oder Funktion wird geändert; nichts wird gelöscht. Prüfung gelöscht → Plan mit
-- (on delete cascade). Verweise auf Anmeldungen/Personen werden beim Lesen geprüft
-- (zurückgezogen oder ausgetreten → nicht mehr angezeigt), der Plan selbst bleibt.
--
-- Anwendung: zuerst Staging; Production NUR mit ausdrücklicher Freigabe (MASTER II).
-- ============================================================================

set check_function_bodies = off;

create table if not exists public.training_private_exam_grounds (
  exam_id uuid not null,
  outline jsonb not null,
  fields jsonb not null,
  permission_ok boolean not null default false,
  terrain jsonb not null default '{}'::jsonb,
  updated_by uuid,
  created_at timestamp with time zone not null default clock_timestamp(),
  updated_at timestamp with time zone not null default clock_timestamp(),
  constraint training_private_exam_grounds_pkey primary key (exam_id),
  constraint training_private_exam_grounds_outline_check check (jsonb_typeof(outline) = 'array' and jsonb_array_length(outline) <= 60),
  constraint training_private_exam_grounds_fields_check check (jsonb_typeof(fields) = 'array' and jsonb_array_length(fields) <= 60),
  constraint training_private_exam_grounds_terrain_check check (jsonb_typeof(terrain) = 'object'),
  constraint training_private_exam_grounds_exam_id_fkey foreign key (exam_id) references public.training_private_exams(id) on delete cascade,
  constraint training_private_exam_grounds_updated_by_fkey foreign key (updated_by) references auth.users(id) on delete set null
);
alter table public.training_private_exam_grounds enable row level security;
revoke all on table public.training_private_exam_grounds from public, anon, authenticated;
grant all on table public.training_private_exam_grounds to service_role;

-- Eingaben: Punktliste {lat,lng}
create or replace function public.training_private_ground_points(r jsonb, lo integer, hi integer)
 returns jsonb
 language plpgsql
 immutable
 set search_path to ''
as $function$
declare p jsonb; out jsonb := '[]'::jsonb;
begin
 if jsonb_typeof(r) is distinct from 'array' or jsonb_array_length(r) not between lo and hi then
  raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
 for p in select * from jsonb_array_elements(r) loop
  if jsonb_typeof(p) <> 'object' or exists(select 1 from jsonb_object_keys(p) k where k not in ('lat','lng')) then
   raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
  out := out || jsonb_build_array(jsonb_build_object(
    'lat', round(public.training_private_number(p, 'lat', -90, 90, false), 7),
    'lng', round(public.training_private_number(p, 'lng', -180, 180, false), 7)));
 end loop;
 return out;
end $function$;

create or replace function public.training_private_ground_time(r jsonb, k text)
 returns text
 language plpgsql
 immutable
 set search_path to ''
as $function$
begin
 if r->k is null or r->k = 'null'::jsonb then return null; end if;
 if jsonb_typeof(r->k) <> 'string' or (r->>k) !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
  raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
 return r->>k;
end $function$;

-- Auswahlwert aus fester Liste (oder null)
create or replace function public.training_private_ground_enum(r jsonb, k text, allowed text[])
 returns text
 language plpgsql
 immutable
 set search_path to ''
as $function$
begin
 if r->k is null or r->k = 'null'::jsonb then return null; end if;
 if jsonb_typeof(r->k) <> 'string' or not ((r->>k) = any(allowed)) then
  raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
 return r->>k;
end $function$;

-- Geländeangaben der Leitung: Sperrlinien (Weg, Graben, Zaun, Strasse), Zufahrt/Abgang, Wind.
create or replace function public.training_private_ground_terrain(r jsonb)
 returns jsonb
 language plpgsql
 immutable
 set search_path to ''
as $function$
declare b jsonb; bars jsonb := '[]'::jsonb; wind numeric;
begin
 if r is null or r = 'null'::jsonb then return '{}'::jsonb; end if;
 if jsonb_typeof(r) <> 'object' or exists(select 1 from jsonb_object_keys(r) k where k not in ('barriers','access','windFrom','firstLeg')) then
  raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
 if r->'barriers' is not null and r->'barriers' <> 'null'::jsonb then
  if jsonb_typeof(r->'barriers') <> 'array' or jsonb_array_length(r->'barriers') > 20 then
   raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
  for b in select * from jsonb_array_elements(r->'barriers') loop
   if jsonb_typeof(b) <> 'object' or exists(select 1 from jsonb_object_keys(b) k where k not in ('kind','points')) or b->'kind' is null then
    raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
   bars := bars || jsonb_build_array(jsonb_build_object(
     'kind', public.training_private_ground_enum(b, 'kind', array['path','ditch','fence','road','other']),
     'points', public.training_private_ground_points(b->'points', 2, 30)));
  end loop;
 end if;
 wind := case when r->'windFrom' is null or r->'windFrom'='null'::jsonb then null else public.training_private_number(r, 'windFrom', 0, 315, true) end;
 if wind is not null and wind::integer % 45 <> 0 then raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
 return jsonb_strip_nulls(jsonb_build_object(
   'barriers', case when jsonb_array_length(bars) > 0 then bars end,
   'access', case when r->'access' is null or r->'access'='null'::jsonb then null else (public.training_private_ground_points(jsonb_build_array(r->'access'), 1, 1))->0 end,
   'windFrom', wind,
   'firstLeg', public.training_private_ground_enum(r, 'firstLeg', array['with','against'])));
end $function$;

-- Fährtenskizze (Vorschlag): {points: 2–40 Punkte, articles: 0–10 Punkte}, sonst nichts.
create or replace function public.training_private_ground_sketch(r jsonb)
 returns jsonb
 language plpgsql
 immutable
 set search_path to ''
as $function$
begin
 if r is null or r = 'null'::jsonb then return null; end if;
 if jsonb_typeof(r) <> 'object' or exists(select 1 from jsonb_object_keys(r) k where k not in ('points','articles')) then
  raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
 return jsonb_build_object('points', public.training_private_ground_points(r->'points', 2, 40),
   'articles', public.training_private_ground_points(coalesce(r->'articles', '[]'::jsonb), 0, 10));
end $function$;

-- Felder prüfen: Anmeldung muss aktiv zur Prüfung gehören, Leger:in Mitglied sein.
create or replace function public.training_private_ground_fields(r jsonb, x uuid, g uuid)
 returns jsonb
 language plpgsql
 stable
 set search_path to ''
as $function$
declare f jsonb; out jsonb := '[]'::jsonb; fid uuid; ent uuid; lay uuid; ids uuid[] := array[]::uuid[]; ents uuid[] := array[]::uuid[];
begin
 if jsonb_typeof(r) is distinct from 'array' or jsonb_array_length(r) > 60 then
  raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
 for f in select * from jsonb_array_elements(r) loop
  if jsonb_typeof(f) <> 'object' or exists(select 1 from jsonb_object_keys(f) k
       where k not in ('fieldId','label','polygon','entryId','layerUserId','layAt','searchAt','note','start','sketch','soil','growth','slope')) then
   raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
  fid := public.training_private_uuid(f, 'fieldId');
  if fid = any(ids) then raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
  ids := ids || fid;
  ent := case when f->'entryId' is null or f->'entryId'='null'::jsonb then null else public.training_private_uuid(f, 'entryId') end;
  if ent is not null then
   if ent = any(ents) or not exists(select 1 from public.training_private_exam_entries e where e.id=ent and e.exam_id=x and e.withdrawn_at is null) then
    raise exception using errcode='P0001', message='GROUP_CONFLICT'; end if;
   ents := ents || ent;
  end if;
  lay := case when f->'layerUserId' is null or f->'layerUserId'='null'::jsonb then null else public.training_private_uuid(f, 'layerUserId') end;
  if lay is not null and not public.training_private_member(g, lay) then raise exception using errcode='P0001', message='GROUP_CONFLICT'; end if;
  out := out || jsonb_build_array(jsonb_build_object(
    'fieldId', fid, 'label', public.training_private_text(f, 'label', 20),
    'polygon', public.training_private_ground_points(f->'polygon', 3, 40),
    'entryId', ent, 'layerUserId', lay,
    'layAt', public.training_private_ground_time(f, 'layAt'), 'searchAt', public.training_private_ground_time(f, 'searchAt'),
    'note', case when f->'note' is null or f->'note'='null'::jsonb then null else public.training_private_text(f, 'note', 200) end,
    'start', case when f->'start' is null or f->'start'='null'::jsonb then null else (public.training_private_ground_points(jsonb_build_array(f->'start'), 1, 1))->0 end,
    'sketch', public.training_private_ground_sketch(f->'sketch'),
    'soil', public.training_private_ground_enum(f, 'soil', array['meadow','field','stubble','forest','mixed']),
    'growth', public.training_private_ground_enum(f, 'growth', array['short','medium','high']),
    'slope', public.training_private_ground_enum(f, 'slope', array['flat','gentle','steep'])));
 end loop;
 return out;
end $function$;

-- Ausgabe je betrachtender Person
create or replace function public.training_private_ground_json(x uuid, u uuid, mgr boolean)
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
 select case when gr.exam_id is null then null else jsonb_build_object(
   'examId', gr.exam_id,
   'outline', case when mgr then gr.outline else null end,
   'permissionOk', case when mgr then gr.permission_ok else null end,
   -- Geländeangaben: Leitung und Leger:innen (für Sperrlinien und Zufahrt), nicht Hundeführer:innen.
   'terrain', case when mgr or exists(select 1 from jsonb_array_elements(gr.fields) lf where (lf->>'layerUserId')::uuid = u) then gr.terrain else null end,
   'updatedAtMs', public.training_private_ms(gr.updated_at),
   'fields', coalesce((
     select jsonb_agg(
       case
         when mgr or (f->>'layerUserId')::uuid = u then f
           || jsonb_build_object('entryId', case when e.id is not null and e.withdrawn_at is null then e.id end,
                                 'layerUserId', case when public.training_private_member(v.group_id, (f->>'layerUserId')::uuid) then f->'layerUserId' else 'null'::jsonb end)
         else jsonb_build_object('fieldId', f->'fieldId', 'label', f->'label', 'polygon', f->'polygon', 'entryId', e.id,
                                 'layerUserId', null, 'layAt', null, 'searchAt', f->'searchAt', 'note', null, 'start', f->'start')
       end order by ord)
     from jsonb_array_elements(gr.fields) with ordinality as a(f, ord)
     left join public.training_private_exam_entries e on e.id = (f->>'entryId')::uuid and e.exam_id = x
     where mgr or (f->>'layerUserId')::uuid = u or (e.handler_id = u and e.withdrawn_at is null)
   ), '[]'::jsonb)) end
 from public.training_private_exams v left join public.training_private_exam_grounds gr on gr.exam_id = v.id
 where v.id = x
$function$;

create or replace function public.training_group_exam_ground_v1(p_action text, p_request jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
 set lock_timeout to '3s'
as $function$
declare
  u uuid := auth.uid(); x uuid; body jsonb; mgr boolean;
  v public.training_private_exams; gr public.training_private_exam_grounds;
  v_outline jsonb; flds jsonb; perm boolean; base numeric; terr jsonb;
begin
 if u is null then raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;
 case p_action

 when 'get' then
  perform public.training_private_plan_keys(p_request, array['examId'], array[]::text[]);
  x := public.training_private_uuid(p_request, 'examId');
  select * into v from public.training_private_exams where id=x;
  if v.id is null or not public.training_private_member(v.group_id, u) then raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;
  mgr := public.training_private_manager(v.group_id, u);
  if v.status='draft' and not mgr then raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;
  body := jsonb_build_object('examId', x, 'canPlan', mgr, 'ground', public.training_private_ground_json(x, u, mgr));

 when 'save' then
  perform public.training_private_plan_keys(p_request, array['examId','outline','fields','permissionOk'], array['baseUpdatedAtMs','terrain']);
  x := public.training_private_uuid(p_request, 'examId');
  if jsonb_typeof(p_request->'permissionOk') is distinct from 'boolean' then raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
  perm := (p_request->>'permissionOk')::boolean;
  base := case when p_request->'baseUpdatedAtMs' is null or p_request->'baseUpdatedAtMs'='null'::jsonb then null
          else public.training_private_number(p_request, 'baseUpdatedAtMs', 0, 9e15, true) end;
  v_outline := case when jsonb_typeof(p_request->'outline')='array' and jsonb_array_length(p_request->'outline')=0 then '[]'::jsonb
             else public.training_private_ground_points(p_request->'outline', 3, 60) end;
  terr := public.training_private_ground_terrain(p_request->'terrain');
  select * into v from public.training_private_exams where id=x;
  if v.id is null or not public.training_private_manager(v.group_id, u) then raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;
  perform public.gd_active();
  perform public.training_private_lock_group(v.group_id);
  select * into v from public.training_private_exams where id=x for update;
  if v.status not in ('draft','published') then raise exception using errcode='P0001', message='GROUP_CONFLICT'; end if;
  flds := public.training_private_ground_fields(p_request->'fields', x, v.group_id);
  select * into gr from public.training_private_exam_grounds where exam_id=x for update;
  if gr.exam_id is null then
   if base is not null then raise exception using errcode='P0001', message='GROUP_CONFLICT'; end if;
   insert into public.training_private_exam_grounds(exam_id, outline, fields, permission_ok, terrain, updated_by) values (x, v_outline, flds, perm, terr, u);
  elsif gr.outline is distinct from v_outline or gr.fields is distinct from flds or gr.permission_ok is distinct from perm or gr.terrain is distinct from terr then
   -- Anderer Stand als der, auf dem geplant wurde → Konflikt statt Überschreiben.
   if base is distinct from public.training_private_ms(gr.updated_at) then raise exception using errcode='P0001', message='GROUP_CONFLICT'; end if;
   update public.training_private_exam_grounds set outline=v_outline, fields=flds, permission_ok=perm, terrain=terr, updated_by=u, updated_at=clock_timestamp() where exam_id=x;
  end if;
  body := jsonb_build_object('examId', x, 'canPlan', true, 'ground', public.training_private_ground_json(x, u, true));

 else raise exception using errcode='22023', message='GROUP_INVALID_REQUEST';
 end case;
 return jsonb_build_object('version', 1, 'serverNowMs', public.training_private_ms(clock_timestamp())) || body;
end $function$;

reset check_function_bodies;

revoke all on function public.training_private_ground_points(jsonb, integer, integer) from public, anon, authenticated;
grant execute on function public.training_private_ground_points(jsonb, integer, integer) to service_role;
revoke all on function public.training_private_ground_time(jsonb, text) from public, anon, authenticated;
grant execute on function public.training_private_ground_time(jsonb, text) to service_role;
revoke all on function public.training_private_ground_enum(jsonb, text, text[]) from public, anon, authenticated;
grant execute on function public.training_private_ground_enum(jsonb, text, text[]) to service_role;
revoke all on function public.training_private_ground_terrain(jsonb) from public, anon, authenticated;
grant execute on function public.training_private_ground_terrain(jsonb) to service_role;
revoke all on function public.training_private_ground_sketch(jsonb) from public, anon, authenticated;
grant execute on function public.training_private_ground_sketch(jsonb) to service_role;
revoke all on function public.training_private_ground_fields(jsonb, uuid, uuid) from public, anon, authenticated;
grant execute on function public.training_private_ground_fields(jsonb, uuid, uuid) to service_role;
revoke all on function public.training_private_ground_json(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.training_private_ground_json(uuid, uuid, boolean) to service_role;
revoke all on function public.training_group_exam_ground_v1(text, jsonb) from public, anon, authenticated;
grant execute on function public.training_group_exam_ground_v1(text, jsonb) to authenticated;
