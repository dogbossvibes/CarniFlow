-- Community Stufe 3: Gruppenchat (Mockup freigegeben 2026-12-03).
--
-- Ein Chat pro Trainingsgruppe (training_private_groups). Lesen und Schreiben
-- nur für die Leitung (owner) und aktive Mitglieder (left_at is null); in einer
-- beendeten Gruppe nur noch lesen. Vorerst nur Text.
--
-- Rein additiv:
--   * neue Tabellen group_chat_messages, group_chat_reads (ohne direkte Rechte
--     für App-Rollen, alles über die Funktionen unten),
--   * group_notify_settings.group_chat (Standard an),
--   * group_notify_outbox.kind erlaubt zusätzlich 'group_chat' (alle bisher
--     erlaubten und vorhandenen Arten bleiben erlaubt),
--     ausdrücklich auch 'community_report' aus 20261206120000_community_report_notify.sql,
--   * community_reports: Quelle 'group_message' und Spalte group_id.
--
-- Moderation: Jede:r kann eine Nachricht melden (community_reports). Die Leitung
-- (owner oder organizer) kann eine Nachricht für alle ausblenden, die eigene
-- Nachricht kann man zurückziehen. Gelöscht wird nie etwas; der Text bleibt für
-- Meldungen erhalten, wird in der App aber nicht mehr ausgeliefert.
-- Blockierung (contact_blocks, beide Richtungen): man sieht die Nachrichten der
-- anderen Person nicht und bekommt keine Mitteilung für sie.
--
-- Mitteilungen: über den bestehenden Gruppen-Versand (group_notify_outbox),
-- höchstens eine pro Person und Gruppe alle 10 Minuten, abschaltbar, nie an
-- sich selbst. Kein Ort, keine Fährte im Text.

begin;

-- ── Daten ───────────────────────────────────────────────────────────────────

create table if not exists public.group_chat_messages (
  id            uuid primary key default gen_random_uuid(),
  group_id      uuid not null references public.training_private_groups(id) on delete cascade,
  sender_id     uuid references auth.users(id) on delete set null,
  sender_name   text not null check (length(sender_name) between 1 and 60),
  body          text not null check (length(body) between 1 and 2000),
  created_at    timestamptz not null default clock_timestamp(),
  withdrawn_at  timestamptz,
  hidden_at     timestamptz,
  hidden_by     uuid references auth.users(id) on delete set null
);
create index if not exists group_chat_messages_group_idx on public.group_chat_messages (group_id, created_at desc);
create index if not exists group_chat_messages_sender_idx on public.group_chat_messages (sender_id, created_at desc);

create table if not exists public.group_chat_reads (
  group_id     uuid not null references public.training_private_groups(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  last_read_at timestamptz not null default clock_timestamp(),
  primary key (group_id, user_id)
);

alter table public.group_chat_messages enable row level security;
alter table public.group_chat_reads enable row level security;
revoke all on public.group_chat_messages, public.group_chat_reads from public, anon, authenticated;

alter table public.group_notify_settings add column if not exists group_chat boolean not null default true;

do $c$
declare r record; kinds text[];
begin
  select array_agg(distinct k) into kinds from (
    select unnest(array['join_request','track_ready','track_searched','training_started',
                        'plan_published','plan_changed','plan_lay_turn','community_report','group_chat']) k
    union select distinct kind from public.group_notify_outbox
  ) x;
  for r in select c.conname from pg_constraint c where c.conrelid='public.group_notify_outbox'::regclass and c.contype='c'
             and pg_get_constraintdef(c.oid) ilike '%kind%' loop
    execute format('alter table public.group_notify_outbox drop constraint %I', r.conname);
  end loop;
  execute format('alter table public.group_notify_outbox add constraint group_notify_outbox_kind_check check (kind = any (%L::text[]))', kinds);
end $c$;

alter table public.community_reports add column if not exists group_id uuid;
do $c$
declare r record;
begin
  for r in select c.conname from pg_constraint c where c.conrelid='public.community_reports'::regclass and c.contype='c'
             and pg_get_constraintdef(c.oid) ilike '%source%' loop
    execute format('alter table public.community_reports drop constraint %I', r.conname);
  end loop;
  alter table public.community_reports add constraint community_reports_source_check
    check (source in ('chat_message', 'contact', 'profile', 'group_message'));
end $c$;

-- ── Hilfen ──────────────────────────────────────────────────────────────────

-- 'leader' | 'member' | null (kein Zugang). Leitung = owner oder organizer.
create or replace function public.group_chat_role(p_group uuid, p_user uuid)
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when g.owner_id = p_user then 'leader'
    when m.user_id is not null and m.role = 'organizer' then 'leader'
    when m.user_id is not null then 'member'
  end
  from public.training_private_groups g
  left join public.training_private_members m
    on m.group_id = g.id and m.user_id = p_user and m.left_at is null
  where g.id = p_group;
$$;
revoke all on function public.group_chat_role(uuid, uuid) from public, anon, authenticated;

create or replace function public.group_chat_blocked(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select p_a is not null and p_b is not null and exists (
    select 1 from public.contact_blocks b
    where (b.blocker_id = p_a and b.blocked_id = p_b) or (b.blocker_id = p_b and b.blocked_id = p_a));
$$;
revoke all on function public.group_chat_blocked(uuid, uuid) from public, anon, authenticated;

create or replace function public.group_chat_message_json(m public.group_chat_messages, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'id', m.id,
    'sender_id', m.sender_id,
    'sender_name', m.sender_name,
    'sender_is_leader', coalesce(public.group_chat_role(m.group_id, m.sender_id) = 'leader', false),
    'mine', m.sender_id = p_viewer,
    'body', case when m.withdrawn_at is null and m.hidden_at is null then m.body end,
    'state', case when m.withdrawn_at is not null then 'withdrawn' when m.hidden_at is not null then 'hidden' else 'visible' end,
    'created_at', m.created_at);
$$;
revoke all on function public.group_chat_message_json(public.group_chat_messages, uuid) from public, anon, authenticated;

-- ── Funktionen für die App ──────────────────────────────────────────────────

-- Nachrichten, neueste zuerst; p_before blättert zurück.
create or replace function public.group_chat_list(p_group uuid, p_before timestamptz default null, p_limit int default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid  uuid := auth.uid();
  v_role text;
  v_open boolean;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  v_role := public.group_chat_role(p_group, v_uid);
  if v_role is null then return null; end if;
  select g.ended_at is null into v_open from public.training_private_groups g where g.id = p_group;
  return jsonb_build_object(
    'role', v_role,
    'can_write', v_open,
    'messages', coalesce((
      select jsonb_agg(public.group_chat_message_json(m, v_uid) order by m.created_at desc)
      from (
        select * from public.group_chat_messages m
        where m.group_id = p_group
          and (p_before is null or m.created_at < p_before)
          and not public.group_chat_blocked(v_uid, m.sender_id)
        order by m.created_at desc
        limit least(greatest(coalesce(p_limit, 50), 1), 100)
      ) m
    ), '[]'::jsonb));
end;
$$;

-- Letzte Nachricht und ungelesene Anzahl für die Karte in der Gruppe.
create or replace function public.group_chat_summary(p_group uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid  uuid := auth.uid();
  v_read timestamptz;
  v_last public.group_chat_messages%rowtype;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if public.group_chat_role(p_group, v_uid) is null then return null; end if;
  select r.last_read_at into v_read from public.group_chat_reads r where r.group_id = p_group and r.user_id = v_uid;
  select * into v_last from public.group_chat_messages m
  where m.group_id = p_group and m.withdrawn_at is null and m.hidden_at is null
    and not public.group_chat_blocked(v_uid, m.sender_id)
  order by m.created_at desc limit 1;
  return jsonb_build_object(
    'last', case when v_last.id is null then null else public.group_chat_message_json(v_last, v_uid) end,
    'unread', (select count(*) from public.group_chat_messages m
               where m.group_id = p_group and m.sender_id is distinct from v_uid
                 and m.withdrawn_at is null and m.hidden_at is null
                 and (v_read is null or m.created_at > v_read)
                 and not public.group_chat_blocked(v_uid, m.sender_id)));
end;
$$;

-- Ergebnis: Nachricht als JSON oder Fehlercode im Feld 'error'
-- ('no_access', 'closed', 'invalid', 'rate_limited').
create or replace function public.group_chat_send(p_group uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid  uuid := auth.uid();
  v_body text := btrim(coalesce(p_body, ''));
  v_name text;
  v_open boolean;
  v_msg  public.group_chat_messages%rowtype;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if public.group_chat_role(p_group, v_uid) is null then return jsonb_build_object('error', 'no_access'); end if;
  select g.ended_at is null into v_open from public.training_private_groups g where g.id = p_group;
  if not v_open then return jsonb_build_object('error', 'closed'); end if;
  if length(v_body) < 1 or length(v_body) > 2000 then return jsonb_build_object('error', 'invalid'); end if;
  if (select count(*) from public.group_chat_messages m
      where m.sender_id = v_uid and m.created_at > clock_timestamp() - interval '1 minute') >= 20 then
    return jsonb_build_object('error', 'rate_limited');
  end if;

  select coalesce(
    (select m.display_name from public.training_private_members m where m.group_id = p_group and m.user_id = v_uid),
    (select nullif(btrim(p.full_name), '') from public.profiles p where p.id = v_uid),
    (select p.username from public.profiles p where p.id = v_uid),
    '—') into v_name;

  insert into public.group_chat_messages (group_id, sender_id, sender_name, body)
  values (p_group, v_uid, left(v_name, 60), v_body)
  returning * into v_msg;

  insert into public.group_chat_reads (group_id, user_id, last_read_at)
  values (p_group, v_uid, v_msg.created_at)
  on conflict (group_id, user_id) do update set last_read_at = greatest(group_chat_reads.last_read_at, excluded.last_read_at);

  return jsonb_build_object('message', public.group_chat_message_json(v_msg, v_uid));
end;
$$;

create or replace function public.group_chat_mark_read(p_group uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if public.group_chat_role(p_group, v_uid) is null then return; end if;
  insert into public.group_chat_reads (group_id, user_id, last_read_at)
  values (p_group, v_uid, clock_timestamp())
  on conflict (group_id, user_id) do update set last_read_at = clock_timestamp();
end;
$$;

-- Eigene Nachricht zurückziehen. true = erledigt.
create or replace function public.group_chat_withdraw(p_message uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  update public.group_chat_messages set withdrawn_at = clock_timestamp()
  where id = p_message and sender_id = v_uid and withdrawn_at is null;
  return found;
end;
$$;

-- Leitung blendet eine Nachricht für alle aus (oder wieder ein). true = erledigt.
create or replace function public.group_chat_hide(p_message uuid, p_hidden boolean default true)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_uid uuid := auth.uid(); v_group uuid;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select m.group_id into v_group from public.group_chat_messages m where m.id = p_message;
  if v_group is null or public.group_chat_role(v_group, v_uid) is distinct from 'leader' then return false; end if;
  update public.group_chat_messages
     set hidden_at = case when p_hidden then coalesce(hidden_at, clock_timestamp()) end,
         hidden_by = case when p_hidden then v_uid end
   where id = p_message;
  return true;
end;
$$;

-- Meldung einer Gruppennachricht. Ergebnis wie community_report_submit.
create or replace function public.group_chat_report(
  p_message uuid, p_reason text, p_note text default null, p_also_block boolean default false)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid  uuid := auth.uid();
  v_msg  public.group_chat_messages%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_ctx  jsonb;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select * into v_msg from public.group_chat_messages where id = p_message;
  if v_msg.id is null or public.group_chat_role(v_msg.group_id, v_uid) is null then return 'not_allowed'; end if;
  if v_msg.sender_id is null or v_msg.sender_id = v_uid
     or p_reason not in ('harassment', 'spam', 'inappropriate', 'animal_welfare', 'other')
     or coalesce(length(v_note), 0) > 1000 then
    return 'invalid';
  end if;
  if (select count(*) from public.community_reports r
      where r.reporter_id = v_uid and r.created_at > now() - interval '1 day') >= 10 then
    return 'rate_limited';
  end if;
  select coalesce(jsonb_agg(x order by x.created_at), '[]'::jsonb) into v_ctx
  from (
    select m.id, m.sender_id, m.sender_name, m.body, m.created_at
    from public.group_chat_messages m
    where m.group_id = v_msg.group_id and m.created_at <= v_msg.created_at
    order by m.created_at desc limit 11
  ) x;
  insert into public.community_reports
    (reporter_id, reported_user_id, source, reason, note, group_id, message_id, context, also_blocked)
  values (v_uid, v_msg.sender_id, 'group_message', p_reason, v_note, v_msg.group_id, v_msg.id, v_ctx, coalesce(p_also_block, false));
  if coalesce(p_also_block, false) then
    perform public.contact_block(v_msg.sender_id);
  end if;
  return 'ok';
end;
$$;

-- Mitteilungen für Gruppenchats: null liest, true/false setzt. Ergebnis: Stand.
create or replace function public.group_chat_notify_setting(p_enabled boolean default null)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_uid uuid := auth.uid(); v_on boolean;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if p_enabled is not null then
    insert into public.group_notify_settings (user_id) values (v_uid) on conflict (user_id) do nothing;
    update public.group_notify_settings set group_chat = p_enabled, updated_at = clock_timestamp() where user_id = v_uid;
  end if;
  select s.group_chat into v_on from public.group_notify_settings s where s.user_id = v_uid;
  return coalesce(v_on, true);
end;
$$;

-- ── Mitteilung bei neuer Nachricht ──────────────────────────────────────────

create or replace function public.group_chat_notify_trigger()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_title text;
  v_text  text;
  r       record;
begin
  -- Eine Mitteilung verhindert nie das Senden.
  begin
    select g.title into v_title from public.training_private_groups g where g.id = new.group_id;
    v_text := left(regexp_replace(new.body, '\s+', ' ', 'g'), 80);
    for r in
      select u.user_id, p.locale
      from (
        select g.owner_id as user_id from public.training_private_groups g where g.id = new.group_id
        union
        select m.user_id from public.training_private_members m where m.group_id = new.group_id and m.left_at is null
      ) u
      join public.profiles p on p.id = u.user_id and p.push_token is not null
      left join public.group_notify_settings s on s.user_id = u.user_id
      where u.user_id is distinct from new.sender_id
        and coalesce(s.group_chat, true)
        and not public.group_chat_blocked(u.user_id, new.sender_id)
        and not exists (
          select 1 from public.group_notify_outbox o
          where o.user_id = u.user_id and o.kind = 'group_chat'
            and o.data->>'groupId' = new.group_id::text
            and o.created_at > clock_timestamp() - interval '10 minutes')
    loop
      insert into public.group_notify_outbox (user_id, kind, title, body, data)
      values (
        r.user_id, 'group_chat',
        left(case coalesce(r.locale, 'de-CH')
               when 'fr-CH' then 'Nouveau message · ' when 'it-CH' then 'Nuovo messaggio · '
               when 'en' then 'New message · ' when 'en-GB' then 'New message · '
               else 'Neue Nachricht · ' end || coalesce(v_title, ''), 120),
        left(new.sender_name || ': ' || v_text, 240),
        jsonb_build_object('type', 'group', 'groupId', new.group_id, 'chat', true));
    end loop;
  exception when others then
    null;
  end;
  return new;
end;
$$;
revoke all on function public.group_chat_notify_trigger() from public, anon, authenticated;

drop trigger if exists group_chat_notify on public.group_chat_messages;
create trigger group_chat_notify after insert on public.group_chat_messages
  for each row execute function public.group_chat_notify_trigger();

revoke all on function public.group_chat_list(uuid, timestamptz, int) from public, anon;
revoke all on function public.group_chat_summary(uuid) from public, anon;
revoke all on function public.group_chat_send(uuid, text) from public, anon;
revoke all on function public.group_chat_mark_read(uuid) from public, anon;
revoke all on function public.group_chat_withdraw(uuid) from public, anon;
revoke all on function public.group_chat_hide(uuid, boolean) from public, anon;
revoke all on function public.group_chat_report(uuid, text, text, boolean) from public, anon;
revoke all on function public.group_chat_notify_setting(boolean) from public, anon;
grant execute on function
  public.group_chat_list(uuid, timestamptz, int), public.group_chat_summary(uuid),
  public.group_chat_send(uuid, text), public.group_chat_mark_read(uuid),
  public.group_chat_withdraw(uuid), public.group_chat_hide(uuid, boolean),
  public.group_chat_report(uuid, text, text, boolean), public.group_chat_notify_setting(boolean)
  to authenticated;

commit;
