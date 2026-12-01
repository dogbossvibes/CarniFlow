-- ============================================================================
-- 20261201120000_training_group_exams.sql
-- Prüfungsplaner, Teil 2 (Konzept pruefungsplaner/konzept.md): Vereinsprüfung.
-- Der Verein (= bestehende Gruppe) plant eine offizielle Prüfung oder eine interne
-- Probeprüfung; Mitglieder melden sich mit eigenem Hund an («Ich starte») und tragen sich
-- als Helfer:in ein. Die offizielle Anmeldung bleibt bei TKGS bzw. dem Verband: hier steht
-- nur der Link zur Ausschreibung, es fliessen keine Daten dorthin.
--
-- Muster wie training_private_plans: für die App gesperrt (RLS ohne Policies, keine Rechte
-- für anon/authenticated); Zugriff NUR über public.training_group_exam_v1(action, request)
-- (security definer, search_path '').
--
-- Rechte:
--   * Planen (anlegen, ändern, veröffentlichen, absagen, abschliessen, Stand setzen,
--     Anmeldung entfernen): Inhaber:in oder Organisator:in (training_private_manager);
--     anlegen/ändern zusätzlich mit ACTIVE über die bestehende Prüfung gd_active
--     (erkennt damit auch Vereinsplätze, keine eigene Abo-Logik).
--   * Mitglied: veröffentlichte Prüfungen der eigenen Gruppe sehen, sich mit EIGENEM Hund
--     anmelden, eigene Anmeldung ändern/zurückziehen, sich als Helfer:in ein-/austragen.
--   * Ehemalige Mitglieder und Nicht-Mitglieder: nichts.
-- Fremde Hunde: Name/Rasse nur, wenn die Besitzerin/der Besitzer den Hund selbst gesetzt hat,
-- ihn noch besitzt, die Hunde-Epoche passt und sie/er noch Mitglied ist (wie Trainingstage).
--
-- Datenwirkung: nur drei neue Tabellen und neue Funktionen. Keine bestehende Tabelle,
-- Policy oder Funktion wird geändert; nichts wird gelöscht. Absagen/Zurückziehen/Austragen
-- setzt Status bzw. withdrawn_at/removed_at, alles bleibt als Verlauf erhalten.
-- Konto-Löschung: eigene Anmeldungen und Helfer-Einträge verschwinden (on delete cascade),
-- Bezug als Planer:in wird geleert (on delete set null). Gelöschter Hund → dog_id null.
-- Gruppe gelöscht → Prüfungen mit (on delete cascade, wie Trainingstage).
--
-- Anwendung: zuerst Staging; Production NUR mit ausdrücklicher Freigabe (MASTER II).
-- ============================================================================

set check_function_bodies = off;

-- 1) Tabellen
create table if not exists public.training_private_exams (
  id uuid not null,
  group_id uuid not null,
  created_by uuid,
  title text not null,
  exam_date date not null,
  location text,
  exam_kinds text[] not null,
  judge text,
  entry_deadline date,
  max_starters integer,
  official_url text,
  practice boolean not null default false,
  notes text,
  helpers_needed jsonb not null default '{}'::jsonb,
  status text not null default 'draft',
  request jsonb not null,
  created_at timestamp with time zone not null default clock_timestamp(),
  updated_at timestamp with time zone not null default clock_timestamp(),
  constraint training_private_exams_pkey primary key (id),
  constraint training_private_exams_title_check check (length(title) between 1 and 80),
  constraint training_private_exams_date_check check (exam_date between date '2000-01-01' and date '2100-12-31'),
  constraint training_private_exams_location_check check (location is null or length(location) between 1 and 120),
  constraint training_private_exams_kinds_check check (cardinality(exam_kinds) between 1 and 9
    and exam_kinds <@ array['igp','ifh','fh','bh','obedience','rally','agility','mondioring','other']::text[]),
  constraint training_private_exams_judge_check check (judge is null or length(judge) between 1 and 120),
  constraint training_private_exams_deadline_check check (entry_deadline is null or entry_deadline <= exam_date),
  constraint training_private_exams_max_check check (max_starters is null or max_starters between 1 and 60),
  constraint training_private_exams_url_check check (official_url is null or (length(official_url) between 12 and 500 and official_url ~ '^https://[^/?#[:space:]]+\.[^[:space:]]+$')),
  constraint training_private_exams_notes_check check (notes is null or length(notes) between 1 and 1000),
  constraint training_private_exams_helpers_check check (jsonb_typeof(helpers_needed) = 'object'),
  constraint training_private_exams_status_check check (status in ('draft', 'published', 'done', 'cancelled')),
  constraint training_private_exams_group_id_fkey foreign key (group_id) references public.training_private_groups(id) on delete cascade,
  constraint training_private_exams_created_by_fkey foreign key (created_by) references auth.users(id) on delete set null
);
create index if not exists training_private_exams_group on public.training_private_exams using btree (group_id, exam_date desc);
alter table public.training_private_exams enable row level security;

create table if not exists public.training_private_exam_entries (
  id uuid not null,
  exam_id uuid not null,
  handler_id uuid not null,
  dog_id uuid,
  dog_epoch uuid,
  exam_type text not null,
  exam_level text,
  state text not null default 'interest',
  withdrawn_at timestamp with time zone,
  created_at timestamp with time zone not null default clock_timestamp(),
  updated_at timestamp with time zone not null default clock_timestamp(),
  constraint training_private_exam_entries_pkey primary key (id),
  constraint training_private_exam_entries_type_check check (exam_type in ('igp','ifh','fh','bh','obedience','rally','agility','mondioring','other')),
  constraint training_private_exam_entries_level_check check (exam_level is null or length(exam_level) between 1 and 20),
  constraint training_private_exam_entries_state_check check (state in ('interest', 'registered', 'confirmed')),
  constraint training_private_exam_entries_dog_check check ((dog_id is null) = (dog_epoch is null)),
  constraint training_private_exam_entries_exam_id_fkey foreign key (exam_id) references public.training_private_exams(id) on delete cascade,
  constraint training_private_exam_entries_handler_id_fkey foreign key (handler_id) references auth.users(id) on delete cascade,
  constraint training_private_exam_entries_dog_id_fkey foreign key (dog_id) references public.dogs(id) on delete set null
);
create index if not exists training_private_exam_entries_exam on public.training_private_exam_entries using btree (exam_id, created_at);
-- Ein Hund startet pro Prüfung höchstens einmal (aktive Anmeldungen).
create unique index if not exists training_private_exam_entries_dog_once on public.training_private_exam_entries (exam_id, dog_id)
  where withdrawn_at is null and dog_id is not null;
alter table public.training_private_exam_entries enable row level security;

create table if not exists public.training_private_exam_helpers (
  id uuid not null,
  exam_id uuid not null,
  user_id uuid not null,
  role text not null,
  removed_at timestamp with time zone,
  created_at timestamp with time zone not null default clock_timestamp(),
  updated_at timestamp with time zone not null default clock_timestamp(),
  constraint training_private_exam_helpers_pkey primary key (id),
  constraint training_private_exam_helpers_role_check check (role in ('layer', 'decoy', 'setup', 'catering')),
  constraint training_private_exam_helpers_exam_id_fkey foreign key (exam_id) references public.training_private_exams(id) on delete cascade,
  constraint training_private_exam_helpers_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade
);
create unique index if not exists training_private_exam_helpers_once on public.training_private_exam_helpers (exam_id, user_id, role)
  where removed_at is null;
alter table public.training_private_exam_helpers enable row level security;

revoke all on table public.training_private_exams, public.training_private_exam_entries, public.training_private_exam_helpers from public, anon, authenticated;
grant all on table public.training_private_exams, public.training_private_exam_entries, public.training_private_exam_helpers to service_role;

-- Gelöschter Hund: on delete set null leert dog_id, die Epoche wird hier mitgeleert.
create or replace function public.training_private_exam_entry_dog_gone()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
 if new.dog_id is null and new.dog_epoch is not null then new.dog_epoch := null; end if;
 return new;
end $function$;
drop trigger if exists training_private_exam_entry_dog_gone on public.training_private_exam_entries;
create trigger training_private_exam_entry_dog_gone before update of dog_id on public.training_private_exam_entries
 for each row execute function public.training_private_exam_entry_dog_gone();

-- 2) Ausgabe (JSON) – nur, was die betrachtende Person sehen darf
create or replace function public.training_private_exam_json(x uuid, with_detail boolean)
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
 select jsonb_build_object(
   'examId', v.id, 'groupId', v.group_id, 'createdByUserId', v.created_by, 'title', v.title,
   'examDate', to_char(v.exam_date, 'YYYY-MM-DD'), 'location', v.location, 'examKinds', to_jsonb(v.exam_kinds),
   'judge', v.judge, 'entryDeadline', to_char(v.entry_deadline, 'YYYY-MM-DD'), 'maxStarters', v.max_starters,
   'officialUrl', v.official_url, 'practice', v.practice, 'notes', v.notes, 'helpersNeeded', v.helpers_needed,
   'status', v.status,
   'startersCount', (select count(*) from public.training_private_exam_entries e where e.exam_id=v.id and e.withdrawn_at is null),
   'createdAtMs', public.training_private_ms(v.created_at), 'updatedAtMs', public.training_private_ms(v.updated_at))
  || case when with_detail then jsonb_build_object(
     'entries', coalesce((select jsonb_agg(jsonb_build_object(
         'entryId', e.id, 'handlerUserId', e.handler_id,
         'handlerName', (select m.display_name from public.training_private_members m where m.group_id=v.group_id and m.user_id=e.handler_id and m.left_at is null),
         'dog', (select jsonb_build_object('dogId', d.id, 'name', d.name, 'breed', d.breed)
                 from public.dogs d
                 where d.id=e.dog_id and d.owner_id=e.handler_id
                   and e.dog_epoch=public.training_private_dog_epoch(d.id)
                   and public.training_private_member(v.group_id, e.handler_id)),
         'examType', e.exam_type, 'examLevel', e.exam_level, 'state', e.state,
         'updatedAtMs', public.training_private_ms(e.updated_at)) order by e.created_at, e.id)
       from public.training_private_exam_entries e where e.exam_id=v.id and e.withdrawn_at is null), '[]'::jsonb),
     'helpers', coalesce((select jsonb_agg(jsonb_build_object(
         'helperId', h.id, 'userId', h.user_id, 'role', h.role,
         'name', (select m.display_name from public.training_private_members m where m.group_id=v.group_id and m.user_id=h.user_id and m.left_at is null))
         order by h.role, h.created_at, h.id)
       from public.training_private_exam_helpers h where h.exam_id=v.id and h.removed_at is null), '[]'::jsonb))
   else '{}'::jsonb end
 from public.training_private_exams v where v.id=x
$function$;

-- 3) Eingaben
create or replace function public.training_private_exam_date(r jsonb, k text)
 returns date
 language plpgsql
 immutable
 set search_path to ''
as $function$
declare v date;
begin
 if jsonb_typeof(r->k) is distinct from 'string' or (r->>k) !~ '^\d{4}-\d{2}-\d{2}$' then
  raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
 begin v := (r->>k)::date; exception when others then raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end;
 if to_char(v, 'YYYY-MM-DD') <> r->>k or v not between date '2000-01-01' and date '2100-12-31' then
  raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
 return v;
end $function$;

create or replace function public.training_private_exam_fields(r jsonb,
  out title text, out exam_date date, out location text, out kinds text[], out judge text, out deadline date,
  out max_starters integer, out url text, out practice boolean, out notes text, out helpers jsonb)
 language plpgsql
 stable
 set search_path to ''
as $function$
declare k text; n numeric;
begin
 title := public.training_private_text(r, 'title', 80);
 exam_date := public.training_private_exam_date(r, 'examDate');
 location := case when r->'location' is null or r->'location'='null'::jsonb then null else public.training_private_text(r, 'location', 120) end;
 judge := case when r->'judge' is null or r->'judge'='null'::jsonb then null else public.training_private_text(r, 'judge', 120) end;
 notes := case when r->'notes' is null or r->'notes'='null'::jsonb then null else public.training_private_text(r, 'notes', 1000) end;
 deadline := case when r->'entryDeadline' is null or r->'entryDeadline'='null'::jsonb then null else public.training_private_exam_date(r, 'entryDeadline') end;
 if deadline is not null and deadline > exam_date then raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
 max_starters := case when r->'maxStarters' is null or r->'maxStarters'='null'::jsonb then null else public.training_private_number(r, 'maxStarters', 1, 60, true)::integer end;
 url := case when r->'officialUrl' is null or r->'officialUrl'='null'::jsonb then null else public.training_private_text(r, 'officialUrl', 500) end;
 if url is not null and (length(url) < 12 or url !~ '^https://[^/?#[:space:]]+\.[^[:space:]]+$') then
  raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
 if jsonb_typeof(r->'practice') is distinct from 'boolean' then raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
 practice := (r->>'practice')::boolean;
 if jsonb_typeof(r->'examKinds') is distinct from 'array' or jsonb_array_length(r->'examKinds') not between 1 and 9
    or exists(select 1 from jsonb_array_elements(r->'examKinds') a where jsonb_typeof(a) <> 'string'
              or (a #>> '{}') not in ('igp','ifh','fh','bh','obedience','rally','agility','mondioring','other')) then
  raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
 select array_agg(distinct a order by a) into kinds from jsonb_array_elements_text(r->'examKinds') a;
 helpers := '{}'::jsonb;
 if r ? 'helpersNeeded' and r->'helpersNeeded' <> 'null'::jsonb then
  if jsonb_typeof(r->'helpersNeeded') <> 'object' then raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
  for k in select jsonb_object_keys(r->'helpersNeeded') loop
   if k not in ('layer','decoy','setup','catering') then raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
   n := public.training_private_number(r->'helpersNeeded', k, 0, 20, true);
   if n > 0 then helpers := helpers || jsonb_build_object(k, n::integer); end if;
  end loop;
 end if;
end $function$;

-- 4) Die eine Schnittstelle
create or replace function public.training_group_exam_v1(p_action text, p_request jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
 set lock_timeout to '3s'
as $function$
declare
  u uuid := auth.uid(); g uuid; x uuid; e uuid; d uuid; h uuid; body jsonb;
  v public.training_private_exams; en public.training_private_exam_entries; hp public.training_private_exam_helpers; f record;
  kind text; lvl text; st text; rl text; turn_on boolean;
  opt text[] := array['location','judge','entryDeadline','maxStarters','officialUrl','notes','helpersNeeded'];
begin
 if u is null then raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;
 case p_action

 when 'list' then
  perform public.training_private_plan_keys(p_request, array['groupId'], array[]::text[]);
  g := public.training_private_uuid(p_request, 'groupId');
  if not public.training_private_member(g, u) then raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;
  body := jsonb_build_object('groupId', g, 'canPlan', public.training_private_manager(g, u),
   'exams', coalesce((select jsonb_agg(public.training_private_exam_json(y.id, false) order by y.exam_date desc, y.id)
     from (select id, exam_date from public.training_private_exams
           where group_id=g and (status<>'draft' or public.training_private_manager(g, u))
           order by exam_date desc limit 100) y), '[]'::jsonb));

 when 'get' then
  perform public.training_private_plan_keys(p_request, array['examId'], array[]::text[]);
  x := public.training_private_uuid(p_request, 'examId');
  select * into v from public.training_private_exams where id=x;
  if not found or not public.training_private_member(v.group_id, u)
     or (v.status='draft' and not public.training_private_manager(v.group_id, u)) then
   raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;
  body := jsonb_build_object('exam', public.training_private_exam_json(x, true), 'canPlan', public.training_private_manager(v.group_id, u));

 when 'create' then
  perform public.training_private_plan_keys(p_request, array['groupId','examId','title','examDate','examKinds','practice'], opt);
  g := public.training_private_uuid(p_request, 'groupId'); x := public.training_private_uuid(p_request, 'examId');
  select * into f from public.training_private_exam_fields(p_request);
  perform public.training_private_lock_group(g);
  select * into v from public.training_private_exams where id=x for update;
  if found then   -- gleiche Anfrage erneut gesendet
   if v.created_by is distinct from u or v.group_id<>g then raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;
   if v.request<>p_request then raise exception using errcode='P0001', message='GROUP_CONFLICT'; end if;
  else
   if not public.training_private_manager(g, u) then raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;
   perform public.gd_active();
   if (select count(*) from public.training_private_exams where group_id=g)>=200
      or (select count(*) from public.training_private_exams where group_id=g and status in ('draft','published'))>=20 then
    raise exception using errcode='P0001', message='GROUP_LIMIT'; end if;
   insert into public.training_private_exams(id, group_id, created_by, title, exam_date, location, exam_kinds, judge, entry_deadline,
     max_starters, official_url, practice, notes, helpers_needed, request)
    values (x, g, u, f.title, f.exam_date, f.location, f.kinds, f.judge, f.deadline, f.max_starters, f.url, f.practice, f.notes, f.helpers, p_request);
  end if;
  body := jsonb_build_object('exam', public.training_private_exam_json(x, true));

 when 'update', 'publish', 'cancel', 'finish' then
  if p_action='update' then perform public.training_private_plan_keys(p_request, array['examId','title','examDate','examKinds','practice'], opt);
  else perform public.training_private_plan_keys(p_request, array['examId'], array[]::text[]); end if;
  x := public.training_private_uuid(p_request, 'examId');
  select group_id into g from public.training_private_exams where id=x;
  if g is null or not public.training_private_manager(g, u) then raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;
  perform public.training_private_lock_group(g);
  select * into v from public.training_private_exams where id=x for update;
  if p_action='update' then
   perform public.gd_active();
   if v.status not in ('draft','published') then raise exception using errcode='P0001', message='GROUP_CONFLICT'; end if;
   select * into f from public.training_private_exam_fields(p_request);
   -- Prüfungsarten nur so ändern, dass keine aktive Anmeldung ihre Art verliert.
   if exists(select 1 from public.training_private_exam_entries en2 where en2.exam_id=x and en2.withdrawn_at is null and not (en2.exam_type = any(f.kinds)))
      or (f.max_starters is not null and f.max_starters < (select count(*) from public.training_private_exam_entries en3 where en3.exam_id=x and en3.withdrawn_at is null)) then
    raise exception using errcode='P0001', message='GROUP_CONFLICT'; end if;
   update public.training_private_exams set title=f.title, exam_date=f.exam_date, location=f.location, exam_kinds=f.kinds, judge=f.judge,
     entry_deadline=f.deadline, max_starters=f.max_starters, official_url=f.url, practice=f.practice, notes=f.notes,
     helpers_needed=f.helpers, updated_at=clock_timestamp() where id=x;
  elsif p_action='publish' then
   if v.status='draft' then update public.training_private_exams set status='published', updated_at=clock_timestamp() where id=x;
   elsif v.status<>'published' then raise exception using errcode='P0001', message='GROUP_CONFLICT'; end if;
  elsif p_action='cancel' then
   if v.status in ('draft','published') then update public.training_private_exams set status='cancelled', updated_at=clock_timestamp() where id=x;
   elsif v.status<>'cancelled' then raise exception using errcode='P0001', message='GROUP_CONFLICT'; end if;
  else
   if v.status='published' then update public.training_private_exams set status='done', updated_at=clock_timestamp() where id=x;
   elsif v.status<>'done' then raise exception using errcode='P0001', message='GROUP_CONFLICT'; end if;
  end if;
  body := jsonb_build_object('exam', public.training_private_exam_json(x, true));

 when 'enter' then
  -- «Ich starte»: nur für sich selbst und nur mit eigenem Hund.
  perform public.training_private_plan_keys(p_request, array['examId','entryId','dogId','examType'], array['examLevel','state']);
  x := public.training_private_uuid(p_request, 'examId'); e := public.training_private_uuid(p_request, 'entryId');
  d := public.training_private_uuid(p_request, 'dogId');
  kind := public.training_private_text(p_request, 'examType', 12);
  lvl := case when p_request->'examLevel' is null or p_request->'examLevel'='null'::jsonb then null else public.training_private_text(p_request, 'examLevel', 20) end;
  st := case when p_request ? 'state' then public.training_private_text(p_request, 'state', 12) else 'interest' end;
  if st not in ('interest','registered','confirmed') then raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
  select group_id into g from public.training_private_exams where id=x;
  if g is null or not public.training_private_member(g, u) then raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;
  if not exists(select 1 from public.dogs y where y.id=d and y.owner_id=u) then
   raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;   -- nie ein fremder Hund
  perform public.training_private_lock_group(g);
  select * into v from public.training_private_exams where id=x for update;
  if v.status<>'published' then raise exception using errcode='P0001', message='GROUP_CONFLICT'; end if;
  if not (kind = any(v.exam_kinds)) then raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
  select * into en from public.training_private_exam_entries where id=e for update;
  if en.id is not null and (en.exam_id<>x or en.handler_id<>u) then
   raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;
  -- Gleicher Hund schon aktiv angemeldet (andere Zeile) → Konflikt statt Doppelstart.
  if exists(select 1 from public.training_private_exam_entries o where o.exam_id=x and o.dog_id=d and o.withdrawn_at is null and o.id<>e) then
   raise exception using errcode='P0001', message='GROUP_CONFLICT'; end if;
  if (en.id is null or en.withdrawn_at is not null)
     and (select count(*) from public.training_private_exam_entries o where o.exam_id=x and o.withdrawn_at is null) >= coalesce(v.max_starters, 60) then
   raise exception using errcode='P0001', message='GROUP_LIMIT'; end if;
  if en.id is not null then
   update public.training_private_exam_entries set dog_id=d, dog_epoch=public.training_private_dog_epoch(d), exam_type=kind, exam_level=lvl,
     state=st, withdrawn_at=null, updated_at=clock_timestamp() where id=e;
  else
   insert into public.training_private_exam_entries(id, exam_id, handler_id, dog_id, dog_epoch, exam_type, exam_level, state)
    values (e, x, u, d, public.training_private_dog_epoch(d), kind, lvl, st);
  end if;
  update public.training_private_exams set updated_at=clock_timestamp() where id=x;
  body := jsonb_build_object('exam', public.training_private_exam_json(x, true));

 when 'withdraw', 'set_state' then
  -- Zurückziehen: eigene Anmeldung oder wer plant. Stand setzen: eigene Anmeldung oder wer plant.
  if p_action='withdraw' then perform public.training_private_plan_keys(p_request, array['examId','entryId'], array[]::text[]);
  else perform public.training_private_plan_keys(p_request, array['examId','entryId','state'], array[]::text[]); end if;
  x := public.training_private_uuid(p_request, 'examId'); e := public.training_private_uuid(p_request, 'entryId');
  select group_id into g from public.training_private_exams where id=x;
  if g is null or not public.training_private_member(g, u) then raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;
  perform public.training_private_lock_group(g);
  select * into v from public.training_private_exams where id=x for update;
  select * into en from public.training_private_exam_entries where id=e and exam_id=x and withdrawn_at is null for update;
  if not found or (en.handler_id<>u and not public.training_private_manager(g, u)) then
   raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;
  if v.status not in ('draft','published') then raise exception using errcode='P0001', message='GROUP_CONFLICT'; end if;
  if p_action='withdraw' then
   update public.training_private_exam_entries set withdrawn_at=clock_timestamp(), updated_at=clock_timestamp() where id=e;
  else
   st := public.training_private_text(p_request, 'state', 12);
   if st not in ('interest','registered','confirmed') then raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
   update public.training_private_exam_entries set state=st, updated_at=clock_timestamp() where id=e;
  end if;
  update public.training_private_exams set updated_at=clock_timestamp() where id=x;
  body := jsonb_build_object('exam', public.training_private_exam_json(x, true));

 when 'help' then
  -- Helfer:in: jede Person nur für sich selbst.
  perform public.training_private_plan_keys(p_request, array['examId','helperId','role','on'], array[]::text[]);
  x := public.training_private_uuid(p_request, 'examId'); h := public.training_private_uuid(p_request, 'helperId');
  rl := public.training_private_text(p_request, 'role', 12);
  if rl not in ('layer','decoy','setup','catering') or jsonb_typeof(p_request->'on') is distinct from 'boolean' then
   raise exception using errcode='22023', message='GROUP_INVALID_REQUEST'; end if;
  turn_on := (p_request->>'on')::boolean;
  select group_id into g from public.training_private_exams where id=x;
  if g is null or not public.training_private_member(g, u) then raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;
  perform public.training_private_lock_group(g);
  select * into v from public.training_private_exams where id=x for update;
  if v.status<>'published' then raise exception using errcode='P0001', message='GROUP_CONFLICT'; end if;
  select * into hp from public.training_private_exam_helpers where id=h for update;
  if hp.id is not null and (hp.exam_id<>x or hp.user_id<>u or hp.role<>rl) then raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;
  if turn_on then
   if hp.id is null or hp.removed_at is not null then
    if exists(select 1 from public.training_private_exam_helpers o where o.exam_id=x and o.user_id=u and o.role=rl and o.removed_at is null) then
     raise exception using errcode='P0001', message='GROUP_CONFLICT'; end if;
    if (select count(*) from public.training_private_exam_helpers o where o.exam_id=x and o.removed_at is null) >= 80 then
     raise exception using errcode='P0001', message='GROUP_LIMIT'; end if;
   end if;
   if hp.id is not null then
    update public.training_private_exam_helpers set removed_at=null, updated_at=clock_timestamp() where id=h;
   else
    insert into public.training_private_exam_helpers(id, exam_id, user_id, role) values (h, x, u, rl);
   end if;
  else
   if hp.id is null then raise exception using errcode='42501', message='GROUP_UNAVAILABLE'; end if;
   update public.training_private_exam_helpers set removed_at=coalesce(removed_at, clock_timestamp()), updated_at=clock_timestamp() where id=h;
  end if;
  body := jsonb_build_object('exam', public.training_private_exam_json(x, true));

 else raise exception using errcode='22023', message='GROUP_INVALID_REQUEST';
 end case;
 return jsonb_build_object('version', 1, 'serverNowMs', public.training_private_ms(clock_timestamp())) || body;
end $function$;

reset check_function_bodies;

-- 5) Rechte: Hilfsfunktionen nur intern, die Schnittstelle nur für angemeldete Personen.
revoke all on function public.training_private_exam_entry_dog_gone() from public, anon, authenticated;
revoke all on function public.training_private_exam_json(uuid, boolean) from public, anon, authenticated;
grant execute on function public.training_private_exam_json(uuid, boolean) to service_role;
revoke all on function public.training_private_exam_date(jsonb, text) from public, anon, authenticated;
grant execute on function public.training_private_exam_date(jsonb, text) to service_role;
revoke all on function public.training_private_exam_fields(jsonb) from public, anon, authenticated;
grant execute on function public.training_private_exam_fields(jsonb) to service_role;
revoke all on function public.training_group_exam_v1(text, jsonb) from public, anon, authenticated;
grant execute on function public.training_group_exam_v1(text, jsonb) to authenticated;
