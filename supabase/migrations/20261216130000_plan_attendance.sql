-- Trainer Hub Stufe 4c: Kurs mit Anwesenheit
-- (Mockup trainerhub/mockup-3-weitere-ideen.png «Kurs mit Anwesenheit», Freigabe der Nutzerin 2026-12-06).
--
-- Ein Kurs ist eine Gruppe mit festen Trainingstagen (training_private_plans). Am Platz hakt
-- die Leitung oder eine Trainer:in pro Trainingstag ab, wer da war, entschuldigt oder
-- unentschuldigt fehlte. Daraus entsteht «3 von 4 bisher» und eine Kursbestätigung
-- (nur für die Person selbst oder für Leitung/Trainer:innen der Gruppe).
--
-- Datenschutz: Mitglieder sehen nur die eigene Anwesenheit. Leitung und Trainer:innen sehen
-- die Anwesenheit ihrer Gruppe. Nichts davon ist öffentlich.
--
-- Rein additiv: neue Tabelle training_plan_attendance (RLS an, kein Direktzugriff) und
-- RPCs plan_attendance_list, plan_attendance_set, course_confirmation.
-- Reihenfolge: nach 20261216120000_notify_quiet_hours.sql (inhaltlich unabhängig).

begin;

create table if not exists public.training_plan_attendance (
  plan_id    uuid not null references public.training_private_plans(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  status     text not null,
  marked_by  uuid references auth.users(id) on delete set null,
  marked_at  timestamptz not null default clock_timestamp(),
  primary key (plan_id, user_id),
  constraint training_plan_attendance_status_check check (status in ('open', 'present', 'excused', 'absent'))
);
create index if not exists training_plan_attendance_user_idx on public.training_plan_attendance (user_id);
alter table public.training_plan_attendance enable row level security;
revoke all on table public.training_plan_attendance from public, anon, authenticated;
grant all on table public.training_plan_attendance to service_role;

-- Darf Anwesenheit führen: Leitung (owner/organizer) oder aktive Trainer:in einer offenen Gruppe.
create or replace function public.plan_attendance_can_edit(p_group uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.group_chat_can_announce(p_group, p_user);
$$;
revoke all on function public.plan_attendance_can_edit(uuid, uuid) from public, anon, authenticated;

-- Gehaltene Termine einer Gruppe bis einschliesslich p_until (ohne Entwürfe und Absagen).
create or replace function public.plan_attendance_held(p_group uuid, p_until timestamptz)
returns setof uuid
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select p.id from public.training_private_plans p
  where p.group_id = p_group and p.status in ('published', 'started', 'done') and p.starts_at <= p_until;
$$;
revoke all on function public.plan_attendance_held(uuid, timestamptz) from public, anon, authenticated;

-- Anwesenheit eines Trainingstags. Leitung/Trainer:innen: alle aktiven Mitglieder.
-- Mitglieder: nur die eigene Zeile. Fremde: null.
create or replace function public.plan_attendance_list(p_plan uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v     public.training_private_plans%rowtype;
  v_edit boolean;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select * into v from public.training_private_plans where id = p_plan;
  if not found or v.status = 'draft' or not exists (
    select 1 from public.training_private_members m where m.group_id = v.group_id and m.user_id = v_uid and m.left_at is null) then
    return null;
  end if;
  v_edit := public.plan_attendance_can_edit(v.group_id, v_uid);
  return jsonb_build_object(
    'can_edit', v_edit and v.status <> 'cancelled',
    'plan', jsonb_build_object(
      'plan_id', v.id, 'group_id', v.group_id, 'title', v.title, 'starts_at', v.starts_at, 'status', v.status,
      'group_title', (select g.title from public.training_private_groups g where g.id = v.group_id),
      -- «Termin 4 von 8»: Position unter allen nicht abgesagten, veröffentlichten Terminen der Gruppe.
      'index', (select count(*) from public.training_private_plans x where x.group_id = v.group_id
                and x.status in ('published', 'started', 'done') and (x.starts_at, x.id) <= (v.starts_at, v.id)),
      'total', (select count(*) from public.training_private_plans x where x.group_id = v.group_id
                and x.status in ('published', 'started', 'done'))),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', m.user_id,
        'name', m.display_name,
        'is_me', m.user_id = v_uid,
        'dog', (select d.name from public.training_private_plan_entries e join public.dogs d on d.id = e.dog_id and d.owner_id = e.handler_id
                where e.plan_id = v.id and e.handler_id = m.user_id and e.removed_at is null and e.handler_response = 'yes' limit 1),
        'response', (select e.handler_response from public.training_private_plan_entries e
                     where e.plan_id = v.id and e.handler_id = m.user_id and e.removed_at is null
                     order by e.updated_at desc limit 1),
        'status', coalesce((select a.status from public.training_plan_attendance a where a.plan_id = v.id and a.user_id = m.user_id), 'open'),
        'present_so_far', (select count(*) from public.training_plan_attendance a
                           where a.user_id = m.user_id and a.status = 'present'
                             and a.plan_id in (select public.plan_attendance_held(v.group_id, v.starts_at))),
        'held_so_far', (select count(*) from public.plan_attendance_held(v.group_id, v.starts_at)))
        order by m.display_name, m.user_id)
      from public.training_private_members m
      join public.training_private_groups g on g.id = m.group_id
      where m.group_id = v.group_id and m.left_at is null
        -- Leitung/Trainer:innen führen die Liste und stehen nicht darauf; Mitglieder sehen nur sich.
        and case when v_edit then m.user_id <> g.owner_id and not m.is_trainer and m.role <> 'organizer'
                 else m.user_id = v_uid end
    ), '[]'::jsonb));
end;
$$;

-- Anwesenheit setzen ('open' = noch nicht abgehakt). Ergebnis: true oder { error }.
create or replace function public.plan_attendance_set(p_plan uuid, p_user uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v     public.training_private_plans%rowtype;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if p_status is null or p_status not in ('open', 'present', 'excused', 'absent') then
    return jsonb_build_object('error', 'invalid');
  end if;
  select * into v from public.training_private_plans where id = p_plan;
  if not found or not public.plan_attendance_can_edit(v.group_id, v_uid) then
    return jsonb_build_object('error', 'no_access');
  end if;
  if v.status not in ('published', 'started', 'done') then
    return jsonb_build_object('error', 'closed');
  end if;
  if not exists (select 1 from public.training_private_members m where m.group_id = v.group_id and m.user_id = p_user and m.left_at is null) then
    return jsonb_build_object('error', 'invalid');
  end if;
  insert into public.training_plan_attendance (plan_id, user_id, status, marked_by)
  values (p_plan, p_user, p_status, v_uid)
  on conflict (plan_id, user_id) do update set status = excluded.status, marked_by = excluded.marked_by, marked_at = clock_timestamp();
  return jsonb_build_object('ok', true);
end;
$$;

-- Kursbestätigung: für sich selbst (p_user null) oder als Leitung/Trainer:in für ein Mitglied.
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
                  join public.profiles pr on pr.id = g.owner_id where g.id = p_group));
end;
$$;

revoke all on function public.plan_attendance_list(uuid) from public, anon;
revoke all on function public.plan_attendance_set(uuid, uuid, text) from public, anon;
revoke all on function public.course_confirmation(uuid, uuid) from public, anon;
grant execute on function public.plan_attendance_list(uuid), public.plan_attendance_set(uuid, uuid, text),
  public.course_confirmation(uuid, uuid) to authenticated;

commit;
