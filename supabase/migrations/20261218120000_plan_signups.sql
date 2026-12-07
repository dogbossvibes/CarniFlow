-- Termine ausgeben: feste Termine zum Anmelden und «Meine Trainings»
-- (Mockup trainerhub/mockup-termine-ausgeben.png, Freigabe der Nutzerin 2026-12-08).
--
-- Die Trainerin gibt mehrere Trainingstage auf einmal für eine oder mehrere eigene Gruppen
-- heraus (plan_batch_create). Wahlweise mit Anmeldung: Plätze pro Termin, Anmeldeschluss,
-- Warteliste mit automatischem Nachrücken. Kund:innen sehen alle kommenden Trainings aus
-- allen Gruppen und offene Terminumfragen in einer Liste (my_trainings).
--
-- Rein additiv:
--   * training_private_plans: neue Spalten signup_open (Standard aus), signup_seats,
--     signup_close_minutes, duration_minutes, batch_id. Bestehende Trainingstage bleiben
--     unverändert (Anmeldung aus, alles null).
--   * neue Tabelle training_plan_signups (RLS an, kein Direktzugriff; nur über Funktionen).
--     Abmelden setzt den Status 'out', nichts wird gelöscht.
--   * group_notify_outbox.kind erlaubt zusätzlich 'plan_batch' und 'plan_signup'.
--   * plan_reminders_run: bei Terminen mit Anmeldung bekommen nur Angemeldete die
--     Erinnerung (sonst unverändert wie 20261217120000).
--   * neue Funktionen plan_batch_create, plan_signup_get, plan_signup_set,
--     plan_signup_batch_join, my_trainings.
--
-- Rechte: Termine ausgeben darf, wer Trainingstage planen darf (Leitung/Organisation,
-- training_private_manager) und ACTIVE hat (gd_active, wie «Trainingstag anlegen»).
-- Anmelden darf jedes aktive Mitglied der Gruppe. Namen der Angemeldeten sehen nur Leitung
-- und Trainer:innen der Gruppe (group_chat_can_announce); Mitglieder sehen nur Zahlen.
--
-- Reihenfolge: nach 20261217120000_trainer_web_reminders.sql (reminder_minutes, plan_reminders_run)
-- und 20261215130000_umfrage_groups.sql (umfrage_gruppen, umfrage_teilnahme).
-- Anwendung: zuerst Staging; Production NUR mit ausdrücklicher Freigabe.

begin;

do $$ begin
  if to_regprocedure('public.plan_reminders_run()') is null then
    raise exception 'Zuerst 20261217120000_trainer_web_reminders.sql ausführen';
  end if;
  if to_regclass('public.umfrage_teilnahme') is null then
    raise exception 'Zuerst 20261215130000_umfrage_groups.sql ausführen';
  end if;
end $$;

-- ── Daten ───────────────────────────────────────────────────────────────────

alter table public.training_private_plans add column if not exists signup_open boolean not null default false;
alter table public.training_private_plans add column if not exists signup_seats integer;
alter table public.training_private_plans add column if not exists signup_close_minutes integer;
alter table public.training_private_plans add column if not exists duration_minutes integer;
alter table public.training_private_plans add column if not exists batch_id uuid;
do $c$ begin
  if not exists (select 1 from pg_constraint where conname = 'training_private_plans_signup_seats_check') then
    alter table public.training_private_plans add constraint training_private_plans_signup_seats_check
      check (signup_seats is null or signup_seats between 1 and 200);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'training_private_plans_signup_close_check') then
    alter table public.training_private_plans add constraint training_private_plans_signup_close_check
      check (signup_close_minutes is null or signup_close_minutes between 0 and 20160);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'training_private_plans_duration_check') then
    alter table public.training_private_plans add constraint training_private_plans_duration_check
      check (duration_minutes is null or duration_minutes between 15 and 720);
  end if;
end $c$;
create index if not exists training_private_plans_batch on public.training_private_plans (batch_id) where batch_id is not null;

create table if not exists public.training_plan_signups (
  plan_id    uuid not null references public.training_private_plans(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  status     text not null,
  position   integer not null default 0,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (plan_id, user_id),
  constraint training_plan_signups_status_check check (status in ('in', 'wait', 'out'))
);
create index if not exists training_plan_signups_user_idx on public.training_plan_signups (user_id);
alter table public.training_plan_signups enable row level security;
revoke all on table public.training_plan_signups from public, anon, authenticated;
grant all on table public.training_plan_signups to service_role;

-- Neue Mitteilungsarten (alle bisherigen Arten bleiben erhalten).
do $c$
declare r record; kinds text[];
begin
  select array_agg(distinct k) into kinds from (
    select unnest(array['join_request','track_ready','track_searched','training_started',
                        'plan_published','plan_changed','plan_lay_turn','community_report','group_chat',
                        'share_paws','group_announcement','umfrage','plan_reminder','plan_batch','plan_signup']) k
    union select distinct kind from public.group_notify_outbox
    union select (regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g'))[1]
      from pg_constraint c where c.conrelid = 'public.group_notify_outbox'::regclass and c.contype = 'c'
        and pg_get_constraintdef(c.oid) ilike '%kind%'
  ) x;
  for r in select c.conname from pg_constraint c where c.conrelid='public.group_notify_outbox'::regclass and c.contype='c'
             and pg_get_constraintdef(c.oid) ilike '%kind%' loop
    execute format('alter table public.group_notify_outbox drop constraint %I', r.conname);
  end loop;
  execute format('alter table public.group_notify_outbox add constraint group_notify_outbox_kind_check check (kind = any (%L::text[]))', kinds);
end $c$;

-- ── Hilfen ──────────────────────────────────────────────────────────────────

-- Leitung, Organisation oder Trainer:in der Gruppe (stehen nicht auf Anmeldelisten).
create or replace function public.plan_signup_is_lead(p_group uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (select 1 from public.training_private_groups g where g.id = p_group and g.owner_id = p_user)
      or exists (select 1 from public.training_private_members m where m.group_id = p_group and m.user_id = p_user
                 and m.left_at is null and (m.role = 'organizer' or m.is_trainer));
$$;
revoke all on function public.plan_signup_is_lead(uuid, uuid) from public, anon, authenticated;

-- Anmeldeschluss eines Trainingstags (null = bis zum Beginn).
create or replace function public.plan_signup_closes_at(v public.training_private_plans)
returns timestamptz
language sql
immutable
set search_path = pg_catalog, public
as $$
  select v.starts_at - make_interval(mins => coalesce(v.signup_close_minutes, 0));
$$;
revoke all on function public.plan_signup_closes_at(public.training_private_plans) from public, anon, authenticated;

-- Anmeldestand für die betrachtende Person. Namen nur für Leitung/Trainer:innen.
create or replace function public.plan_signup_json(v public.training_private_plans, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'open', v.signup_open,
    'seats', v.signup_seats,
    'closes_at', public.plan_signup_closes_at(v),
    'closed', v.status <> 'published' or public.plan_signup_closes_at(v) <= clock_timestamp(),
    'in_count', (select count(*) from public.training_plan_signups s where s.plan_id = v.id and s.status = 'in'),
    'wait_count', (select count(*) from public.training_plan_signups s where s.plan_id = v.id and s.status = 'wait'),
    'my_status', (select s.status from public.training_plan_signups s where s.plan_id = v.id and s.user_id = p_viewer),
    'my_wait_pos', (select case when me.status = 'wait' then (
                      select 1 + count(*) from public.training_plan_signups o
                      where o.plan_id = v.id and o.status = 'wait' and (o.position, o.user_id) < (me.position, me.user_id)) end
                    from public.training_plan_signups me where me.plan_id = v.id and me.user_id = p_viewer),
    'people', case when public.group_chat_can_announce(v.group_id, p_viewer) then coalesce((
      select jsonb_agg(jsonb_build_object('user_id', s.user_id, 'name', m.display_name, 'status', s.status)
                       order by case s.status when 'in' then 0 when 'wait' then 1 else 2 end, s.position, m.display_name)
      from public.training_plan_signups s
      join public.training_private_members m on m.group_id = v.group_id and m.user_id = s.user_id and m.left_at is null
      where s.plan_id = v.id), '[]'::jsonb) end);
$$;
revoke all on function public.plan_signup_json(public.training_private_plans, uuid) from public, anon, authenticated;

-- Push an eine Person (respektiert Push-Token und Schalter «Trainingstage», Ruhezeit 21–7 Uhr).
create or replace function public.plan_signup_push(p_user uuid, p_kind text, p_title text, p_body text, p_data jsonb)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if not exists (select 1 from public.profiles pr where pr.id = p_user and pr.push_token is not null) then return; end if;
  if exists (select 1 from public.group_notify_settings s where s.user_id = p_user and not s.plans) then return; end if;
  insert into public.group_notify_outbox (user_id, kind, title, body, data, send_after)
  values (p_user, p_kind, left(p_title, 120), left(p_body, 240), p_data,
          public.group_notify_quiet_until(clock_timestamp()));
end;
$$;
revoke all on function public.plan_signup_push(uuid, text, text, text, jsonb) from public, anon, authenticated;

-- Texte der Mitteilungen (Sprache der empfangenden Person).
create or replace function public.plan_batch_text(p_loc text, p_who text, p_count int, p_first timestamptz, p_signup boolean)
returns jsonb
language plpgsql
immutable
set search_path = pg_catalog, public
as $$
declare
  loc text := coalesce(p_loc, 'de-CH');
  dm text := to_char(p_first at time zone 'Europe/Zurich', 'DD.MM.');
begin
  return case
    when loc = 'fr-CH' then jsonb_build_object('title', '📅 Nouvelles dates d’entraînement',
      'body', p_who || ' · ' || p_count || ' date(s) dès le ' || dm || case when p_signup then ' · Inscris-toi maintenant.' else '.' end)
    when loc = 'it-CH' then jsonb_build_object('title', '📅 Nuove date di allenamento',
      'body', p_who || ' · ' || p_count || ' date dal ' || dm || case when p_signup then ' · Iscriviti ora.' else '.' end)
    when loc in ('en', 'en-GB') then jsonb_build_object('title', '📅 New training dates',
      'body', p_who || ' · ' || p_count || ' date(s) from ' || dm || case when p_signup then ' · Sign up now.' else '.' end)
    when loc = 'gsw-CH' then jsonb_build_object('title', '📅 Neui Trainingstermin',
      'body', p_who || ' · ' || p_count || ' Termin ab ' || dm || case when p_signup then ' · Jetzt aamälde.' else '.' end)
    else jsonb_build_object('title', '📅 Neue Trainingstermine',
      'body', p_who || ' · ' || p_count || ' Termin(e) ab ' || dm || case when p_signup then ' · Jetzt anmelden.' else '.' end)
  end;
end;
$$;
revoke all on function public.plan_batch_text(text, text, int, timestamptz, boolean) from public, anon, authenticated;

create or replace function public.plan_moved_up_text(p_loc text, p_title text, p_starts timestamptz)
returns jsonb
language plpgsql
immutable
set search_path = pg_catalog, public
as $$
declare
  loc text := coalesce(p_loc, 'de-CH');
  w text := to_char(p_starts at time zone 'Europe/Zurich', 'DD.MM. HH24:MI');
begin
  return case
    when loc = 'fr-CH' then jsonb_build_object('title', '✅ Une place s’est libérée', 'body', '« ' || p_title || ' » ' || w || ' · Tu es inscrit·e.')
    when loc = 'it-CH' then jsonb_build_object('title', '✅ Si è liberato un posto', 'body', '«' || p_title || '» ' || w || ' · Sei iscritto/a.')
    when loc in ('en', 'en-GB') then jsonb_build_object('title', '✅ A place opened up', 'body', '“' || p_title || '” ' || w || ' · You are in.')
    when loc = 'gsw-CH' then jsonb_build_object('title', '✅ Es Plätzli isch frei worde', 'body', '«' || p_title || '» ' || w || ' · Du bisch debii.')
    else jsonb_build_object('title', '✅ Ein Platz ist frei geworden', 'body', '«' || p_title || '» ' || w || ' · Du bist dabei.')
  end;
end;
$$;
revoke all on function public.plan_moved_up_text(text, text, timestamptz) from public, anon, authenticated;

-- Freie Plätze mit der Warteliste füllen (älteste zuerst), bis zum Beginn, mit Push.
create or replace function public.plan_signup_move_up(p_plan uuid)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v public.training_private_plans%rowtype;
  r record; n int := 0; free int; txt jsonb;
begin
  select * into v from public.training_private_plans where id = p_plan;
  if not found or v.status <> 'published' or v.starts_at <= clock_timestamp() then return 0; end if;
  free := case when v.signup_seats is null then 1000000
               else v.signup_seats - (select count(*) from public.training_plan_signups s where s.plan_id = p_plan and s.status = 'in') end;
  for r in select s.user_id, pr.locale from public.training_plan_signups s
             left join public.profiles pr on pr.id = s.user_id
            where s.plan_id = p_plan and s.status = 'wait'
              and exists (select 1 from public.training_private_members m where m.group_id = v.group_id and m.user_id = s.user_id and m.left_at is null)
            order by s.position, s.user_id limit greatest(free, 0) loop
    update public.training_plan_signups set status = 'in', updated_at = clock_timestamp() where plan_id = p_plan and user_id = r.user_id;
    txt := public.plan_moved_up_text(r.locale, v.title, v.starts_at);
    perform public.plan_signup_push(r.user_id, 'plan_signup', txt ->> 'title', txt ->> 'body',
      jsonb_build_object('type', 'group', 'groupId', v.group_id, 'planId', v.id));
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.plan_signup_move_up(uuid) from public, anon, authenticated;

-- ── Termine ausgeben ────────────────────────────────────────────────────────

-- Anfrage: { groupIds: uuid[], title, startsAtMs: number[], durationMinutes?, meetingPoint?,
--            signup: boolean, seats?, closeMinutes?, reminderMinutes? }
-- Ergebnis: { batch_id, plans, notified } oder { error: 'invalid' | 'no_access' | 'limit' }.
-- Jede Person bekommt EINE Mitteilung, auch bei mehreren Gruppen und Terminen.
create or replace function public.plan_batch_create(p_request jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := clock_timestamp();
  v_batch uuid := gen_random_uuid();
  v_groups uuid[];
  v_starts timestamptz[];
  v_title text := btrim(coalesce(p_request ->> 'title', ''));
  v_mp text := nullif(btrim(coalesce(p_request ->> 'meetingPoint', '')), '');
  v_signup boolean := coalesce((p_request ->> 'signup')::boolean, false);
  v_seats int := nullif(p_request ->> 'seats', '')::int;
  v_close int := nullif(p_request ->> 'closeMinutes', '')::int;
  v_dur int := nullif(p_request ->> 'durationMinutes', '')::int;
  v_rem int := nullif(p_request ->> 'reminderMinutes', '')::int;
  v_who text;
  g uuid; s timestamptz; n int := 0; notified int := 0; r record; txt jsonb;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  begin
    select array_agg(distinct x::uuid) into v_groups from jsonb_array_elements_text(p_request -> 'groupIds') x;
    select array_agg(distinct to_timestamp((x::numeric) / 1000) order by to_timestamp((x::numeric) / 1000))
      into v_starts from jsonb_array_elements_text(p_request -> 'startsAtMs') x;
  exception when others then
    return jsonb_build_object('error', 'invalid');
  end;
  if v_groups is null or cardinality(v_groups) not between 1 and 10
     or v_starts is null or cardinality(v_starts) not between 1 and 20
     or length(v_title) not between 1 and 80
     or (v_mp is not null and length(v_mp) > 120)
     or (v_seats is not null and v_seats not between 1 and 200)
     or (v_close is not null and v_close not between 0 and 20160)
     or (v_dur is not null and v_dur not between 15 and 720)
     or (v_rem is not null and v_rem not in (60, 120, 180, 720, 1440, 2880))
     or v_starts[1] <= v_now or v_starts[cardinality(v_starts)] > v_now + interval '400 days' then
    return jsonb_build_object('error', 'invalid');
  end if;
  if not v_signup then v_seats := null; v_close := null; end if;

  foreach g in array v_groups loop
    if not public.training_private_manager(g, v_uid)
       or not exists (select 1 from public.training_private_groups x where x.id = g and x.ended_at is null) then
      return jsonb_build_object('error', 'no_access');
    end if;
  end loop;
  perform public.gd_active();

  foreach g in array v_groups loop
    perform public.training_private_lock_group(g);
    if (select count(*) from public.training_private_plans where group_id = g) + cardinality(v_starts) > 500
       or (select count(*) from public.training_private_plans where group_id = g and status in ('draft', 'published', 'started'))
          + cardinality(v_starts) > 30 then
      return jsonb_build_object('error', 'limit');
    end if;
    foreach s in array v_starts loop
      insert into public.training_private_plans (id, group_id, created_by, title, starts_at, meeting_point, status, request,
        reminder_minutes, signup_open, signup_seats, signup_close_minutes, duration_minutes, batch_id)
      values (gen_random_uuid(), g, v_uid, v_title, s, v_mp, 'published',
        jsonb_build_object('batch', v_batch, 'source', 'plan_batch_create'),
        v_rem, v_signup, v_seats, v_close, v_dur, v_batch);
      n := n + 1;
    end loop;
  end loop;

  -- Eine Mitteilung pro Person (Mitglieder ohne Leitung/Trainer:innen, ohne sich selbst).
  v_who := coalesce((select m.display_name from public.training_private_members m
                     where m.group_id = v_groups[1] and m.user_id = v_uid and m.left_at is null),
                    (select g2.title from public.training_private_groups g2 where g2.id = v_groups[1]), '');
  for r in
    select m.user_id, (array_agg(m.group_id order by m.group_id))[1] as group_id, min(pr.locale) as locale,
           count(distinct m.group_id) as gcount
    from public.training_private_members m
    join public.profiles pr on pr.id = m.user_id
    where m.group_id = any (v_groups) and m.left_at is null and m.user_id <> v_uid
      and not public.plan_signup_is_lead(m.group_id, m.user_id)
    group by m.user_id
  loop
    txt := public.plan_batch_text(r.locale, v_who, cardinality(v_starts) * r.gcount::int, v_starts[1], v_signup);
    perform public.plan_signup_push(r.user_id, 'plan_batch', txt ->> 'title', txt ->> 'body',
      jsonb_build_object('type', 'group', 'groupId', r.group_id, 'batch', v_batch));
    notified := notified + 1;
  end loop;
  return jsonb_build_object('batch_id', v_batch, 'plans', n, 'notified', notified);
end;
$$;

-- ── Anmelden ────────────────────────────────────────────────────────────────

-- Anmeldestand eines Trainingstags; null, wenn die Person ihn nicht sehen darf.
create or replace function public.plan_signup_get(p_plan uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v public.training_private_plans%rowtype;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select * into v from public.training_private_plans where id = p_plan;
  if not found or v.status = 'draft' or not public.training_private_member(v.group_id, v_uid) then return null; end if;
  return public.plan_signup_json(v, v_uid)
    || jsonb_build_object('plan_id', v.id, 'is_lead', public.plan_signup_is_lead(v.group_id, v_uid),
                          'duration_minutes', v.duration_minutes, 'batch_id', v.batch_id);
end;
$$;

-- An- (p_join true) oder abmelden. Ergebnis: { status } oder { error: 'no_access' | 'closed' | 'invalid' }.
-- Volle Termine: Warteliste. Abmelden geht bis zum Beginn; dann rückt die Warteliste nach.
create or replace function public.plan_signup_set(p_plan uuid, p_join boolean)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v public.training_private_plans%rowtype;
  v_old text; v_new text; v_pos int;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if p_join is null then return jsonb_build_object('error', 'invalid'); end if;
  select * into v from public.training_private_plans where id = p_plan for update;
  if not found or not public.training_private_member(v.group_id, v_uid) or v.status = 'draft' then
    return jsonb_build_object('error', 'no_access');
  end if;
  if not v.signup_open then return jsonb_build_object('error', 'invalid'); end if;
  if public.plan_signup_is_lead(v.group_id, v_uid) then return jsonb_build_object('error', 'invalid'); end if;
  if v.status <> 'published' or v.starts_at <= clock_timestamp()
     or (p_join and public.plan_signup_closes_at(v) <= clock_timestamp()) then
    return jsonb_build_object('error', 'closed');
  end if;
  select s.status into v_old from public.training_plan_signups s where s.plan_id = p_plan and s.user_id = v_uid;

  if not p_join then
    v_new := 'out';
  elsif v_old in ('in', 'wait') then
    v_new := v_old;
  elsif v.signup_seats is null
     or (select count(*) from public.training_plan_signups s where s.plan_id = p_plan and s.status = 'in') < v.signup_seats then
    v_new := 'in';
  else
    v_new := 'wait';
  end if;
  select coalesce(max(s.position), 0) + 1 into v_pos from public.training_plan_signups s where s.plan_id = p_plan;
  insert into public.training_plan_signups (plan_id, user_id, status, position)
  values (p_plan, v_uid, v_new, v_pos)
  on conflict (plan_id, user_id) do update set status = excluded.status,
    position = case when training_plan_signups.status = excluded.status then training_plan_signups.position else excluded.position end,
    updated_at = clock_timestamp();
  if v_old = 'in' and v_new = 'out' then
    perform public.plan_signup_move_up(p_plan);
  end if;
  return jsonb_build_object('status', v_new);
end;
$$;

-- «Bei allen freien Terminen anmelden»: nur Termine mit freiem Platz, keine Warteliste.
-- Ergebnis: { joined } (Anzahl neu angemeldet).
create or replace function public.plan_signup_batch_join(p_batch uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  r record; res jsonb; n int := 0;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  for r in select p.id from public.training_private_plans p
            where p.batch_id = p_batch and p.signup_open and p.status = 'published'
              and public.plan_signup_closes_at(p) > clock_timestamp()
              and public.training_private_member(p.group_id, v_uid)
              and not public.plan_signup_is_lead(p.group_id, v_uid)
              and not exists (select 1 from public.training_plan_signups s where s.plan_id = p.id and s.user_id = v_uid and s.status in ('in', 'wait'))
              and (p.signup_seats is null or (select count(*) from public.training_plan_signups s where s.plan_id = p.id and s.status = 'in') < p.signup_seats)
            order by p.starts_at loop
    res := public.plan_signup_set(r.id, true);
    if res ->> 'status' = 'in' then n := n + 1; end if;
  end loop;
  return jsonb_build_object('joined', n);
end;
$$;

-- ── Meine Trainings ─────────────────────────────────────────────────────────

-- Alle kommenden Trainingstage aus allen eigenen Gruppen (ohne Entwürfe), festgelegte
-- Terminumfragen und offene Terminumfragen, zu denen die Person eingeladen ist.
create or replace function public.my_trainings()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare v_uid uuid := auth.uid(); v_now timestamptz := clock_timestamp();
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  return jsonb_build_object(
    'plans', coalesce((
      select jsonb_agg(jsonb_build_object(
        'plan_id', p.id, 'group_id', p.group_id, 'group_title', g.title, 'title', p.title,
        'starts_at', p.starts_at, 'duration_minutes', p.duration_minutes, 'status', p.status,
        'meeting_point', p.meeting_point, 'batch_id', p.batch_id, 'reminder_minutes', p.reminder_minutes,
        'is_lead', public.plan_signup_is_lead(p.group_id, v_uid),
        'response', (select e.handler_response from public.training_private_plan_entries e
                     where e.plan_id = p.id and e.handler_id = v_uid and e.removed_at is null
                     order by e.updated_at desc limit 1),
        'signup', public.plan_signup_json(p, v_uid))
        order by p.starts_at, p.id)
      from public.training_private_plans p
      join public.training_private_groups g on g.id = p.group_id and g.ended_at is null
      join public.training_private_members m on m.group_id = p.group_id and m.user_id = v_uid and m.left_at is null
      where p.status in ('published', 'started')
        and p.starts_at > v_now - interval '3 hours'
        and p.starts_at < v_now + interval '180 days'), '[]'::jsonb),
    'fixed_polls', coalesce((
      select jsonb_agg(jsonb_build_object(
        'umfrage_id', u.id, 'title', coalesce(u.titel, array_to_string(u.training_arten, ', ')),
        'trainer_name', u.trainer_name,
        'starts_at', (t.datum + t.uhrzeit_von) at time zone 'Europe/Zurich',
        'ends_at', (t.datum + t.uhrzeit_bis) at time zone 'Europe/Zurich',
        'place', t.ort,
        'teilnahme', (select x.status from public.umfrage_teilnahme x where x.umfrage_id = u.id and x.user_id = v_uid))
        order by t.datum, t.uhrzeit_von)
      from public.trainer_umfragen u
      join public.umfrage_termine t on t.id = u.festgelegt_termin_id
      where (exists (select 1 from public.umfrage_einladungen e where e.umfrage_id = u.id and e.user_id = v_uid) or u.trainer_id = v_uid)
        and (t.datum + t.uhrzeit_von) at time zone 'Europe/Zurich' > v_now - interval '3 hours'
        and (t.datum + t.uhrzeit_von) at time zone 'Europe/Zurich' < v_now + interval '180 days'), '[]'::jsonb),
    'open_polls', coalesce((
      select jsonb_agg(jsonb_build_object(
        'umfrage_id', u.id, 'title', coalesce(u.titel, array_to_string(u.training_arten, ', ')),
        'trainer_name', u.trainer_name, 'answer_until', u.antwort_bis,
        'answered', exists (select 1 from public.umfrage_antworten a where a.umfrage_id = u.id and a.user_id = v_uid))
        order by coalesce(u.antwort_bis, u.created_at + interval '30 days'), u.id)
      from public.trainer_umfragen u
      where u.status = 'offen' and u.festgelegt_termin_id is null
        and (u.antwort_bis is null or u.antwort_bis > v_now)
        and u.trainer_id is distinct from v_uid
        and u.created_at > v_now - interval '90 days'
        and exists (select 1 from public.umfrage_einladungen e where e.umfrage_id = u.id and e.user_id = v_uid)), '[]'::jsonb));
end;
$$;

-- ── Erinnerung: bei Anmeldung nur an Angemeldete ────────────────────────────

-- Wie 20261217120000; neu nur: Termine mit Anmeldung erinnern ausschliesslich Angemeldete.
create or replace function public.plan_reminders_run()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_now timestamptz := clock_timestamp();
  p record; r record; txt jsonb; n int := 0;
begin
  for p in
    select pl.id, pl.group_id, pl.title, pl.starts_at, pl.signup_open, g.title as group_title, g.owner_id
    from public.training_private_plans pl
    join public.training_private_groups g on g.id = pl.group_id and g.ended_at is null
    where pl.reminder_minutes is not null and pl.reminder_sent_at is null
      and pl.status = 'published'
      and pl.starts_at > v_now
      and pl.starts_at - make_interval(mins => pl.reminder_minutes) <= v_now
    order by pl.starts_at
    limit 200
    for update of pl skip locked
  loop
    update public.training_private_plans set reminder_sent_at = v_now where id = p.id;
    for r in
      select m.user_id, pr.locale
      from public.training_private_members m
      join public.profiles pr on pr.id = m.user_id and pr.push_token is not null
      left join public.group_notify_settings s on s.user_id = m.user_id
      where m.group_id = p.group_id and m.left_at is null
        and m.user_id <> p.owner_id and not m.is_trainer and m.role <> 'organizer'
        and coalesce(s.plans, true)
        -- Wer nur «Nein» gesagt hat, bekommt keine Erinnerung.
        and not (exists (select 1 from public.training_private_plan_entries e
                         where e.plan_id = p.id and e.handler_id = m.user_id and e.removed_at is null and e.handler_response = 'no')
                 and not exists (select 1 from public.training_private_plan_entries e
                                 where e.plan_id = p.id and e.handler_id = m.user_id and e.removed_at is null and e.handler_response <> 'no'))
        -- Mit Anmeldung: nur, wer angemeldet ist.
        and (not p.signup_open or exists (select 1 from public.training_plan_signups x
                                          where x.plan_id = p.id and x.user_id = m.user_id and x.status = 'in'))
    loop
      txt := public.plan_reminder_text(r.locale, p.title, coalesce(p.group_title, ''), p.starts_at, v_now);
      insert into public.group_notify_outbox (user_id, kind, title, body, data)
      values (r.user_id, 'plan_reminder', left(txt ->> 'title', 120), left(txt ->> 'body', 240),
              jsonb_build_object('type', 'group', 'groupId', p.group_id, 'planId', p.id));
      n := n + 1;
    end loop;
  end loop;
  return n;
end;
$$;
revoke all on function public.plan_reminders_run() from public, anon, authenticated;
grant execute on function public.plan_reminders_run() to service_role;

-- ── Rechte ──────────────────────────────────────────────────────────────────

revoke all on function public.plan_batch_create(jsonb) from public, anon;
revoke all on function public.plan_signup_get(uuid) from public, anon;
revoke all on function public.plan_signup_set(uuid, boolean) from public, anon;
revoke all on function public.plan_signup_batch_join(uuid) from public, anon;
revoke all on function public.my_trainings() from public, anon;
grant execute on function public.plan_batch_create(jsonb) to authenticated;
grant execute on function public.plan_signup_get(uuid) to authenticated;
grant execute on function public.plan_signup_set(uuid, boolean) to authenticated;
grant execute on function public.plan_signup_batch_join(uuid) to authenticated;
grant execute on function public.my_trainings() to authenticated;

commit;
