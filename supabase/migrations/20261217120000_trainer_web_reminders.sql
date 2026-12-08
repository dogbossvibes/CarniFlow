-- Trainer Hub im Browser + Trainingserinnerung
-- (Mockup trainerhub/mockup-browser-trainerhub.png, Freigabe der Nutzerin 2026-12-07:
--  «ja das passt», dazu Erinnerung an die Teilnehmenden, Trainer:in wählt wie lange vorher).
--
-- 1. Browser-Zugang: web_access_v2() sagt getrennt, ob das Konto den Vereins-Planer (wie
--    bisher club_web_access) und/oder den Trainer Hub im Browser öffnen darf. Trainer Hub:
--    Leitung (owner/organizer) oder aktive Trainer:in mindestens einer offenen Gruppe.
--    club_web_access_v1 bleibt unverändert für ältere Browser-Stände.
-- 2. Übersicht im Browser: trainer_web_overview() mit letzten Mitteilungen (nur Zahl
--    «gelesen») und Umfragen (nur Zahlen) aus Gruppen, in denen das Konto senden darf.
-- 3. Kurs als Tabelle: course_attendance_matrix(group) und Mindestquote
--    (training_private_groups.course_min_present, course_min_present_set).
-- 4. Trainingserinnerung: training_private_plans.reminder_minutes (Trainer:in wählt),
--    plan_reminder_set/plan_reminder_get, Versand per pg_cron alle 5 Minuten über den
--    bestehenden Ausgang group_notify_outbox (neue Art 'plan_reminder', Schalter «plans»).
--
-- Datenwirkung: rein additiv. Neue Spalten mit null als Standard, keine Zeile geändert oder
-- gelöscht. Bestehende Trainingstage haben keine Erinnerung (null), bis jemand sie einstellt.
-- Reihenfolge: nach 20261216130000_plan_attendance.sql.

begin;

-- ── Spalten ─────────────────────────────────────────────────────────────────

alter table public.training_private_plans add column if not exists reminder_minutes integer;
alter table public.training_private_plans add column if not exists reminder_sent_at timestamptz;
alter table public.training_private_plans drop constraint if exists training_private_plans_reminder_check;
alter table public.training_private_plans add constraint training_private_plans_reminder_check
  check (reminder_minutes is null or reminder_minutes in (60, 120, 180, 720, 1440, 2880));
create index if not exists training_private_plans_reminder_due
  on public.training_private_plans (starts_at) where reminder_minutes is not null and reminder_sent_at is null;

alter table public.training_private_groups add column if not exists course_min_present integer;
alter table public.training_private_groups drop constraint if exists training_private_groups_course_min_check;
alter table public.training_private_groups add constraint training_private_groups_course_min_check
  check (course_min_present is null or course_min_present between 1 and 100);

-- Zeit oder Vorlauf geändert: Erinnerung darf erneut kommen.
create or replace function public.training_plan_reminder_reset()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.starts_at is distinct from old.starts_at or new.reminder_minutes is distinct from old.reminder_minutes then
    new.reminder_sent_at := null;
  end if;
  return new;
end;
$$;
drop trigger if exists training_plan_reminder_reset on public.training_private_plans;
create trigger training_plan_reminder_reset before update of starts_at, reminder_minutes on public.training_private_plans
  for each row execute function public.training_plan_reminder_reset();

-- Neue Mitteilungsart (alle bisherigen Arten bleiben erhalten).
do $c$
declare r record; kinds text[];
begin
  select array_agg(distinct k) into kinds from (
    select unnest(array['join_request','track_ready','track_searched','training_started',
                        'plan_published','plan_changed','plan_lay_turn','community_report','group_chat',
                        'share_paws','group_announcement','umfrage','plan_reminder']) k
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

-- ── 1. Browser-Zugang ───────────────────────────────────────────────────────

create or replace function public.trainer_web_access(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.training_private_groups g
    where g.ended_at is null and public.group_chat_can_announce(g.id, p_user));
$$;
revoke all on function public.trainer_web_access(uuid) from public, anon, authenticated;
grant execute on function public.trainer_web_access(uuid) to service_role;

create or replace function public.web_access_v2()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare u uuid := auth.uid();
begin
  if u is null then return jsonb_build_object('version', 2, 'club', false, 'trainer', false); end if;
  return jsonb_build_object('version', 2,
    'club', coalesce(public.club_web_access(u), false),
    'trainer', coalesce(public.trainer_web_access(u), false));
end;
$$;
revoke all on function public.web_access_v2() from public, anon;
grant execute on function public.web_access_v2() to authenticated, service_role;

-- ── 2. Übersicht ────────────────────────────────────────────────────────────

create or replace function public.trainer_web_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  return jsonb_build_object(
    -- Eine Zeile je Mitteilung (an mehrere Gruppen: einmal, «gelesen» zusammengezählt).
    'announcements', coalesce((
      select jsonb_agg(x.j order by x.at desc) from (
        select max(m.created_at) as at, jsonb_build_object(
          'title', min(coalesce(m.title, left(m.body, 80))),
          'created_at', max(m.created_at),
          'groups', count(*),
          'group_title', min(g.title),
          'read_count', sum((public.group_chat_read_counts(m) ->> 'read_count')::int),
          'reader_total', sum((public.group_chat_read_counts(m) ->> 'reader_total')::int)) as j
        from public.group_chat_messages m
        join public.training_private_groups g on g.id = m.group_id
        where m.kind = 'announcement' and m.withdrawn_at is null and m.hidden_at is null
          and m.created_at > clock_timestamp() - interval '30 days'
          and public.group_chat_can_announce(m.group_id, u)
        group by coalesce(m.broadcast_id, m.id)
        order by max(m.created_at) desc
        limit 8) x), '[]'::jsonb),
    'polls', coalesce((
      select jsonb_agg(x.j order by x.at desc) from (
        select max(m.created_at) as at, jsonb_build_object(
          'question', min(m.body),
          'created_at', max(m.created_at),
          'closes_at', min(p.closes_at),
          'anonymous', bool_and(p.anonymous),
          'groups', count(*),
          'group_title', min(g.title),
          'votes', (select count(*) from public.group_chat_poll_votes v where v.broadcast_id = p.broadcast_id),
          'people', sum((public.group_chat_read_counts(m) ->> 'reader_total')::int)) as j
        from public.group_chat_messages m
        join public.group_chat_polls p on p.message_id = m.id
        join public.training_private_groups g on g.id = m.group_id
        where m.kind = 'poll' and m.withdrawn_at is null and m.hidden_at is null
          and m.created_at > clock_timestamp() - interval '30 days'
          and public.group_chat_can_announce(m.group_id, u)
        group by p.broadcast_id
        order by max(m.created_at) desc
        limit 8) x), '[]'::jsonb));
end;
$$;
revoke all on function public.trainer_web_overview() from public, anon;
grant execute on function public.trainer_web_overview() to authenticated;

-- ── 3. Kurs als Tabelle ─────────────────────────────────────────────────────

-- Alle veröffentlichten Termine der Gruppe (ohne Entwürfe, ohne Absagen) mal alle Mitglieder.
-- Nur Leitung/Trainer:innen der Gruppe; sonst null.
create or replace function public.course_attendance_matrix(p_group uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare u uuid := auth.uid(); g public.training_private_groups%rowtype;
begin
  if u is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if not public.plan_attendance_can_edit(p_group, u) then return null; end if;
  select * into g from public.training_private_groups where id = p_group;
  return jsonb_build_object(
    'group_id', g.id, 'group_title', g.title, 'min_present', g.course_min_present,
    'now', clock_timestamp(),
    'plans', coalesce((
      select jsonb_agg(jsonb_build_object('plan_id', p.id, 'title', p.title, 'starts_at', p.starts_at, 'status', p.status,
                                          'reminder_minutes', p.reminder_minutes)
                       order by p.starts_at, p.id)
      from public.training_private_plans p
      where p.group_id = p_group and p.status in ('published', 'started', 'done')), '[]'::jsonb),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', m.user_id, 'name', m.display_name,
        'marks', coalesce((
          select jsonb_object_agg(a.plan_id::text, a.status)
          from public.training_plan_attendance a
          join public.training_private_plans p on p.id = a.plan_id and p.group_id = p_group
          where a.user_id = m.user_id and a.status <> 'open'), '{}'::jsonb))
        order by m.display_name, m.user_id)
      from public.training_private_members m
      where m.group_id = p_group and m.left_at is null
        and m.user_id <> g.owner_id and not m.is_trainer and m.role <> 'organizer'), '[]'::jsonb));
end;
$$;

create or replace function public.course_min_present_set(p_group uuid, p_min integer)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if not public.plan_attendance_can_edit(p_group, u) then return jsonb_build_object('error', 'no_access'); end if;
  if p_min is not null and (p_min < 1 or p_min > 100) then return jsonb_build_object('error', 'invalid'); end if;
  update public.training_private_groups set course_min_present = p_min where id = p_group;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.course_attendance_matrix(uuid) from public, anon;
revoke all on function public.course_min_present_set(uuid, integer) from public, anon;
grant execute on function public.course_attendance_matrix(uuid), public.course_min_present_set(uuid, integer) to authenticated;

-- Kursbestätigung: wie bisher, zusätzlich die Mindestquote (ältere Apps ignorieren das Feld).
create or replace function public.course_confirmation(p_group uuid, p_user uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_who uuid := coalesce(p_user, auth.uid());
  v_name text;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if v_who <> v_uid and not public.plan_attendance_can_edit(p_group, v_uid) then return null; end if;
  select m.display_name into v_name from public.training_private_members m
   where m.group_id = p_group and m.user_id = v_who and m.left_at is null;
  if not found then return null; end if;
  return jsonb_build_object(
    'group_title', (select g.title from public.training_private_groups g where g.id = p_group),
    'name', v_name,
    'held', (select count(*) from public.plan_attendance_held(p_group, clock_timestamp())),
    'total', (select count(*) from public.training_private_plans p where p.group_id = p_group and p.status in ('published', 'started', 'done')),
    'present', (select count(*) from public.training_plan_attendance a where a.user_id = v_who and a.status = 'present'
                and a.plan_id in (select public.plan_attendance_held(p_group, clock_timestamp()))),
    'dates', coalesce((select jsonb_agg(p.starts_at order by p.starts_at)
                       from public.training_private_plans p join public.training_plan_attendance a on a.plan_id = p.id
                       where p.group_id = p_group and a.user_id = v_who and a.status = 'present'
                         and p.status in ('published', 'started', 'done') and p.starts_at <= clock_timestamp()), '[]'::jsonb),
    'issued_by', (select coalesce(nullif(btrim(pr.full_name), ''), '—') from public.training_private_groups g
                  join public.profiles pr on pr.id = g.owner_id where g.id = p_group),
    'min_present', (select g.course_min_present from public.training_private_groups g where g.id = p_group));
end;
$$;
revoke all on function public.course_confirmation(uuid, uuid) from public, anon;
grant execute on function public.course_confirmation(uuid, uuid) to authenticated;

-- ── 4. Trainingserinnerung ──────────────────────────────────────────────────

-- Vorlauf setzen (null = keine Erinnerung). Wer Trainingstage planen oder Anwesenheit führen darf.
create or replace function public.plan_reminder_set(p_plan uuid, p_minutes integer)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare u uuid := auth.uid(); v public.training_private_plans%rowtype;
begin
  if u is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if p_minutes is not null and p_minutes not in (60, 120, 180, 720, 1440, 2880) then
    return jsonb_build_object('error', 'invalid');
  end if;
  select * into v from public.training_private_plans where id = p_plan;
  if not found or not (public.training_private_manager(v.group_id, u) or public.plan_attendance_can_edit(v.group_id, u)) then
    return jsonb_build_object('error', 'no_access');
  end if;
  if v.status not in ('draft', 'published') then return jsonb_build_object('error', 'closed'); end if;
  -- updated_at bleibt: die Erinnerung ist keine Planänderung und löst keine Mitteilung aus.
  update public.training_private_plans set reminder_minutes = p_minutes where id = p_plan;
  return jsonb_build_object('ok', true);
end;
$$;

-- Vorlauf lesen: alle Mitglieder der Gruppe (für die Anzeige «Erinnerung 1 Tag vorher»).
create or replace function public.plan_reminder_get(p_plan uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare u uuid := auth.uid(); v public.training_private_plans%rowtype;
begin
  if u is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select * into v from public.training_private_plans where id = p_plan;
  if not found or not exists (select 1 from public.training_private_groups g where g.id = v.group_id and g.owner_id = u)
     and not exists (select 1 from public.training_private_members m where m.group_id = v.group_id and m.user_id = u and m.left_at is null) then
    return null;
  end if;
  return jsonb_build_object('minutes', v.reminder_minutes, 'sent', v.reminder_sent_at is not null);
end;
$$;

revoke all on function public.plan_reminder_set(uuid, integer) from public, anon;
revoke all on function public.plan_reminder_get(uuid) from public, anon;
grant execute on function public.plan_reminder_set(uuid, integer), public.plan_reminder_get(uuid) to authenticated;

-- Text je Sprache. «wann» ist z. B. «heute um 18:00», «morgen um 18:00», «am 12.12. um 18:00».
create or replace function public.plan_reminder_text(p_loc text, p_title text, p_group text, p_starts timestamptz, p_now timestamptz)
returns jsonb
language plpgsql
immutable
set search_path = pg_catalog, public
as $$
declare
  d int := (p_starts at time zone 'Europe/Zurich')::date - (p_now at time zone 'Europe/Zurich')::date;
  hm text := to_char(p_starts at time zone 'Europe/Zurich', 'HH24:MI');
  dm text := to_char(p_starts at time zone 'Europe/Zurich', 'DD.MM.');
  loc text := coalesce(p_loc, 'de-CH');
  w text;
begin
  w := case
    when loc = 'fr-CH' then case d when 0 then 'aujourd’hui à ' || hm when 1 then 'demain à ' || hm else 'le ' || dm || ' à ' || hm end
    when loc = 'it-CH' then case d when 0 then 'oggi alle ' || hm when 1 then 'domani alle ' || hm else 'il ' || dm || ' alle ' || hm end
    when loc in ('en', 'en-GB') then case d when 0 then 'today at ' || hm when 1 then 'tomorrow at ' || hm else 'on ' || dm || ' at ' || hm end
    when loc = 'gsw-CH' then case d when 0 then 'hüt am ' || hm when 1 then 'morn am ' || hm else 'am ' || dm || ' am ' || hm end
    else case d when 0 then 'heute um ' || hm when 1 then 'morgen um ' || hm else 'am ' || dm || ' um ' || hm end
  end;
  return case
    when loc = 'fr-CH' then jsonb_build_object('title', 'Rappel · ' || p_group, 'body', '« ' || p_title || ' » ' || w || '.')
    when loc = 'it-CH' then jsonb_build_object('title', 'Promemoria · ' || p_group, 'body', '«' || p_title || '» ' || w || '.')
    when loc in ('en', 'en-GB') then jsonb_build_object('title', 'Reminder · ' || p_group, 'body', '“' || p_title || '” ' || w || '.')
    when loc = 'gsw-CH' then jsonb_build_object('title', 'Erinnerig · ' || p_group, 'body', '«' || p_title || '» ' || w || '.')
    else jsonb_build_object('title', 'Erinnerung · ' || p_group, 'body', '«' || p_title || '» ' || w || '.')
  end;
end;
$$;
revoke all on function public.plan_reminder_text(text, text, text, timestamptz, timestamptz) from public, anon, authenticated;

-- Fällige Erinnerungen in den Ausgang legen. Empfänger: aktive Mitglieder ohne Leitung/Trainer:innen,
-- die nicht abgesagt haben, mit Push-Token und eingeschaltetem Schalter «Trainingstage».
-- Der Treffpunkt steht nie in der Mitteilung. Läuft per pg_cron alle 5 Minuten.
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
    select pl.id, pl.group_id, pl.title, pl.starts_at, g.title as group_title, g.owner_id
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

commit;

do $cron$
begin
  if to_regclass('cron.job') is null then
    raise notice 'pg_cron fehlt: Trainingserinnerungen nicht geplant';
    return;
  end if;
  if not exists (select 1 from cron.job where jobname = 'anyvo-plan-reminders-v1') then
    perform cron.schedule('anyvo-plan-reminders-v1', '*/5 * * * *',
      $job$set statement_timeout='20s'; select public.plan_reminders_run();$job$);
  end if;
end
$cron$;
