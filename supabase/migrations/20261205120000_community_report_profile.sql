-- Community Stufe 1 + 2: Melden, Chat-Sperre nach Blockieren, Profil für Kontakte.
--
-- Rein additiv. Keine bestehende Tabelle, Zeile oder Policy wird gelöscht oder
-- umgeschrieben; bestehende Chats und Nachrichten bleiben lesbar.
--
-- 1. Chat-Sperre: Nach dem Blockieren konnte die Gegenseite in einem bestehenden
--    1:1-Chat (connection_messages) weiter schreiben, weil die Schreib-Policy nur
--    die Beteiligung an der Verbindung prüft. Eine zusätzliche RESTRICTIVE
--    Policy verlangt nun: Verbindung nicht 'blocked' und kein Eintrag in
--    contact_blocks zwischen den beiden, in keine Richtung. Restrictive wirkt per
--    UND mit allen vorhandenen Policies, unabhängig von deren Namen.
-- 2. Meldungen (community_reports): nur über community_report_submit(). Die
--    meldende Person sieht ihre eigenen Meldungen, sonst niemand in der App.
--    Bearbeitung durch das ANYVO-Team mit service_role (Dashboard).
-- 3. Profil (community_profiles): pro Bereich ein Schalter, Standard aus. Gelesen
--    wird nur über community_profile_view(): bestätigte Verbindung oder
--    gemeinsame aktive Trainingsgruppe, nie bei Blockierung. Hunde, Sparten,
--    Gruppen und Prüfungen kommen live aus den bestehenden Tabellen (nur wenige
--    harmlose Felder), Abzeichen als Momentaufnahme aus der App, weil sie dort
--    berechnet werden. Nie enthalten: Orte, Fährten, Gesundheit, Notizen,
--    Richter, Termine, Kontaktdaten.

begin;

-- ── 1. Chat-Sperre ──────────────────────────────────────────────────────────

create or replace function public.connection_chat_send_allowed(p_chat_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.connection_chats ch
    join public.connections c on c.id = ch.connection_id
    where ch.id = p_chat_id
      and auth.uid() in (c.owner_user_id, c.connected_user_id)
      and c.status is distinct from 'blocked'
      and not exists (
        select 1 from public.contact_blocks b
        where (b.blocker_id = c.owner_user_id and b.blocked_id = c.connected_user_id)
           or (b.blocker_id = c.connected_user_id and b.blocked_id = c.owner_user_id)
      )
  );
$$;
revoke all on function public.connection_chat_send_allowed(uuid) from public, anon;
grant execute on function public.connection_chat_send_allowed(uuid) to authenticated;

do $$
begin
  if to_regclass('public.connection_messages') is not null then
    execute 'drop policy if exists connection_messages_block_guard on public.connection_messages';
    execute 'create policy connection_messages_block_guard on public.connection_messages
               as restrictive for insert to authenticated
               with check (public.connection_chat_send_allowed(chat_id))';
  end if;
end $$;

-- ── 2. Meldungen ────────────────────────────────────────────────────────────

create table if not exists public.community_reports (
  id               uuid primary key default gen_random_uuid(),
  reporter_id      uuid references auth.users(id) on delete set null,
  reported_user_id uuid references auth.users(id) on delete set null,
  source           text not null check (source in ('chat_message', 'contact', 'profile')),
  reason           text not null check (reason in ('harassment', 'spam', 'inappropriate', 'animal_welfare', 'other')),
  note             text check (note is null or length(note) <= 1000),
  chat_id          uuid,
  message_id       uuid,
  context          jsonb not null default '[]'::jsonb,
  also_blocked     boolean not null default false,
  status           text not null default 'open' check (status in ('open', 'in_review', 'resolved', 'dismissed')),
  created_at       timestamptz not null default now(),
  resolved_at      timestamptz
);
create index if not exists community_reports_open_idx on public.community_reports (status, created_at desc);
create index if not exists community_reports_reporter_idx on public.community_reports (reporter_id, created_at desc);

alter table public.community_reports enable row level security;
revoke all on public.community_reports from anon, authenticated;
grant select on public.community_reports to authenticated;

drop policy if exists community_reports_select_own on public.community_reports;
create policy community_reports_select_own on public.community_reports
  for select to authenticated using (reporter_id = auth.uid());

-- Ergebnis: 'ok', 'invalid', 'not_allowed', 'rate_limited'.
create or replace function public.community_report_submit(
  p_reported_user uuid,
  p_reason        text,
  p_note          text default null,
  p_message_id    uuid default null,
  p_also_block    boolean default false
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid     uuid := auth.uid();
  v_chat    uuid;
  v_msg_at  timestamptz;
  v_sender  uuid;
  v_context jsonb := '[]'::jsonb;
  v_note    text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_reported_user is null or p_reported_user = v_uid
     or p_reason not in ('harassment', 'spam', 'inappropriate', 'animal_welfare', 'other')
     or coalesce(length(v_note), 0) > 1000 then
    return 'invalid';
  end if;

  -- Höchstens 10 Meldungen pro Tag und Person.
  if (select count(*) from public.community_reports r
      where r.reporter_id = v_uid and r.created_at > now() - interval '1 day') >= 10 then
    return 'rate_limited';
  end if;

  -- Melden nur, wenn eine Verbindung besteht oder bestand (auch blockiert),
  -- oder man eine aktive Trainingsgruppe teilt. So lassen sich keine
  -- beliebigen Konten melden.
  if not exists (
    select 1 from public.connections c
    where (c.owner_user_id = v_uid and c.connected_user_id = p_reported_user)
       or (c.owner_user_id = p_reported_user and c.connected_user_id = v_uid)
  ) and not public.community_share_group(v_uid, p_reported_user) then
    return 'not_allowed';
  end if;

  if p_message_id is not null then
    select m.chat_id, m.created_at, m.sender_id into v_chat, v_msg_at, v_sender
    from public.connection_messages m
    join public.connection_chats ch on ch.id = m.chat_id
    join public.connections c on c.id = ch.connection_id
    where m.id = p_message_id
      and ((c.owner_user_id = v_uid and c.connected_user_id = p_reported_user)
        or (c.owner_user_id = p_reported_user and c.connected_user_id = v_uid));
    if v_chat is null or v_sender is distinct from p_reported_user then
      return 'not_allowed';
    end if;
    -- Momentaufnahme: die gemeldete Nachricht und bis zu 10 davor.
    select coalesce(jsonb_agg(x order by x.created_at), '[]'::jsonb) into v_context
    from (
      select m.id, m.sender_id, m.message_type, m.content, m.created_at
      from public.connection_messages m
      where m.chat_id = v_chat and m.created_at <= v_msg_at
      order by m.created_at desc
      limit 11
    ) x;
  end if;

  insert into public.community_reports
    (reporter_id, reported_user_id, source, reason, note, chat_id, message_id, context, also_blocked)
  values
    (v_uid, p_reported_user, case when p_message_id is null then 'contact' else 'chat_message' end,
     p_reason, v_note, v_chat, p_message_id, v_context, coalesce(p_also_block, false));

  if coalesce(p_also_block, false) then
    perform public.contact_block(p_reported_user);
  end if;

  return 'ok';
end;
$$;

-- ── 3. Profil für Kontakte ──────────────────────────────────────────────────

create table if not exists public.community_profiles (
  user_id            uuid primary key references auth.users(id) on delete cascade,
  show_groups        boolean not null default false,
  show_sparten       boolean not null default false,
  show_dogs          boolean not null default false,
  show_badges        boolean not null default false,
  show_exams         boolean not null default false,
  -- Momentaufnahme [{ "id": "streakWeeks", "tier": 2 }, …] aus der App.
  badges             jsonb not null default '[]'::jsonb,
  badges_updated_at  timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint community_profiles_badges_shape check (
    jsonb_typeof(badges) = 'array' and jsonb_array_length(badges) <= 30
    and length(badges::text) <= 2000)
);

alter table public.community_profiles enable row level security;
revoke all on public.community_profiles from anon, authenticated;
grant select, insert, update on public.community_profiles to authenticated;

drop policy if exists community_profiles_select_own on public.community_profiles;
create policy community_profiles_select_own on public.community_profiles
  for select to authenticated using (user_id = auth.uid());
drop policy if exists community_profiles_insert_own on public.community_profiles;
create policy community_profiles_insert_own on public.community_profiles
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists community_profiles_update_own on public.community_profiles;
create policy community_profiles_update_own on public.community_profiles
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Gemeinsame aktive Trainingsgruppe (Mitglied oder Leitung, Gruppe nicht beendet).
create or replace function public.community_share_group(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  with ga as (
    select g.id from public.training_private_groups g
    where g.ended_at is null
      and (g.owner_id = p_a or exists (
        select 1 from public.training_private_members m
        where m.group_id = g.id and m.user_id = p_a and m.left_at is null))
  )
  select exists (
    select 1 from public.training_private_groups g
    where g.id in (select id from ga)
      and (g.owner_id = p_b or exists (
        select 1 from public.training_private_members m
        where m.group_id = g.id and m.user_id = p_b and m.left_at is null))
  );
$$;
revoke all on function public.community_share_group(uuid, uuid) from public, anon, authenticated;

-- Profil einer Person, so wie sie es freigegeben hat. NULL = nicht sichtbar.
-- Die eigene Person darf sich selbst ansehen (Vorschau).
create or replace function public.community_profile_view(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid  uuid := auth.uid();
  v_cp   public.community_profiles%rowtype;
  v_prof record;
  v_out  jsonb;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_user is null then return null; end if;

  if p_user <> v_uid then
    if exists (
      select 1 from public.contact_blocks b
      where (b.blocker_id = v_uid and b.blocked_id = p_user)
         or (b.blocker_id = p_user and b.blocked_id = v_uid)
    ) then
      return null;
    end if;
    if not exists (
      select 1 from public.connections c
      where c.status = 'accepted'
        and ((c.owner_user_id = v_uid and c.connected_user_id = p_user)
          or (c.owner_user_id = p_user and c.connected_user_id = v_uid))
    ) and not public.community_share_group(v_uid, p_user) then
      return null;
    end if;
  end if;

  select p.full_name, p.username, p.aktive_sparten into v_prof
  from public.profiles p where p.id = p_user;
  select * into v_cp from public.community_profiles where user_id = p_user;

  v_out := jsonb_build_object(
    'user_id', p_user,
    'name', v_prof.full_name,
    'username', v_prof.username,
    'is_self', p_user = v_uid,
    'groups', null, 'sparten', null, 'dogs', null, 'badges', null, 'exams', null,
    'badges_updated_at', null
  );
  if v_cp.user_id is null then
    return v_out;
  end if;

  if v_cp.show_groups then
    v_out := v_out || jsonb_build_object('groups', coalesce((
      select jsonb_agg(g.title order by g.title)
      from public.training_private_groups g
      where g.ended_at is null
        and (g.owner_id = p_user or exists (
          select 1 from public.training_private_members m
          where m.group_id = g.id and m.user_id = p_user and m.left_at is null))
    ), '[]'::jsonb));
  end if;

  if v_cp.show_sparten then
    v_out := v_out || jsonb_build_object('sparten', to_jsonb(coalesce(v_prof.aktive_sparten, array[]::text[])));
  end if;

  if v_cp.show_dogs then
    v_out := v_out || jsonb_build_object('dogs', coalesce((
      select jsonb_agg(jsonb_build_object(
               'name', d.name, 'breed', d.breed,
               'birth_year', extract(year from d.birth_date)::int,
               'discipline', d.discipline)
             order by d.name)
      from public.dogs d where d.owner_id = p_user
    ), '[]'::jsonb));
  end if;

  if v_cp.show_badges then
    v_out := v_out || jsonb_build_object('badges', v_cp.badges, 'badges_updated_at', v_cp.badges_updated_at);
  end if;

  if v_cp.show_exams then
    v_out := v_out || jsonb_build_object('exams', coalesce((
      select jsonb_agg(x.j order by x.exam_date desc)
      from (
        select e.exam_date, jsonb_build_object(
                 'type', coalesce(e.exam_type_label, e.exam_type),
                 'level', e.exam_level,
                 'date', e.exam_date,
                 'points', e.total_points,
                 'max_points', e.max_points,
                 'rating', e.rating,
                 'dog_name', d.name) as j
        from public.dog_exam_results e
        join public.dogs d on d.id = e.dog_id and d.owner_id = p_user
        where e.owner_id = p_user and e.deleted_at is null and e.passed is true
        order by e.exam_date desc
        limit 10
      ) x
    ), '[]'::jsonb));
  end if;

  return v_out;
end;
$$;

revoke all on function public.community_report_submit(uuid, text, text, uuid, boolean) from public, anon;
revoke all on function public.community_profile_view(uuid) from public, anon;
grant execute on function public.community_report_submit(uuid, text, text, uuid, boolean) to authenticated;
grant execute on function public.community_profile_view(uuid) to authenticated;

commit;
