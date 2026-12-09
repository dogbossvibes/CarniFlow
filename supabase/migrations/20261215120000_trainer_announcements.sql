-- Trainer Hub Stufe 1: Mitteilungen an eine oder mehrere Gruppen
-- (Mockup trainerhub/mockup-1-gruppen-ansprechen.png, Freigabe der Nutzerin 2026-12-06).
--
-- Eine Mitteilung ist eine hervorgehobene Nachricht im bestehenden Gruppenchat
-- (keine Pinnwand, Entscheid 2026-12-04). Sie kann bis zu einem Datum oben im
-- Chat angeheftet werden. Senden dürfen die Leitung (owner, organizer) und
-- aktive Trainer:innen der Gruppe (training_private_members.is_trainer).
--
-- Rein additiv:
--   * group_chat_messages: neue Spalten kind ('text' | 'announcement', Standard
--     'text'), title, pinned_until, broadcast_id, broadcast_count. Alle
--     bestehenden Nachrichten bleiben unverändert ('text', ohne Titel).
--   * group_notify_outbox.kind erlaubt zusätzlich 'group_announcement' (alle
--     bisher erlaubten und vorhandenen Arten bleiben erlaubt, auch die aus der
--     bisherigen Prüfung gelesenen, z. B. 'share_paws').
--   * neue Funktionen group_chat_can_announce, group_announce, group_chat_unpin,
--     trainer_hub_groups.
--   * group_chat_message_json, group_chat_list und group_chat_notify_trigger
--     werden ersetzt. Alle bisherigen Felder bleiben gleich, es kommen nur Felder
--     dazu (ältere App-Versionen ignorieren sie).
--
-- Gelesen-Zähler: nur als Zahl und nur für Personen, die Mitteilungen senden
-- dürfen; keine Namen. Grundlage ist group_chat_reads (gibt es schon).
-- Datenwirkung: keine bestehende Zeile wird geändert oder gelöscht.
-- Reihenfolge: nach 20261206140000_group_chat.sql und 20261207120000_group_chat_deleted_account.sql.

begin;

do $$ begin
  if to_regclass('public.group_chat_messages') is null then
    raise exception 'Zuerst 20261206140000_group_chat.sql ausführen';
  end if;
end $$;

-- ── Daten ───────────────────────────────────────────────────────────────────

alter table public.group_chat_messages add column if not exists kind text not null default 'text';
alter table public.group_chat_messages add column if not exists title text;
alter table public.group_chat_messages add column if not exists pinned_until timestamptz;
alter table public.group_chat_messages add column if not exists broadcast_id uuid;
alter table public.group_chat_messages add column if not exists broadcast_count smallint;

do $c$ begin
  if not exists (select 1 from pg_constraint where conname = 'group_chat_messages_kind_check') then
    alter table public.group_chat_messages add constraint group_chat_messages_kind_check
      check (kind in ('text', 'announcement'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'group_chat_messages_title_check') then
    alter table public.group_chat_messages add constraint group_chat_messages_title_check
      check (title is null or length(title) between 1 and 80);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'group_chat_messages_broadcast_count_check') then
    alter table public.group_chat_messages add constraint group_chat_messages_broadcast_count_check
      check (broadcast_count is null or broadcast_count between 1 and 20);
  end if;
end $c$;

create index if not exists group_chat_messages_pinned_idx on public.group_chat_messages (group_id, pinned_until)
  where kind = 'announcement' and pinned_until is not null;

do $c$
declare r record; kinds text[];
begin
  select array_agg(distinct k) into kinds from (
    select unnest(array['join_request','track_ready','track_searched','training_started',
                        'plan_published','plan_changed','plan_lay_turn','community_report','group_chat',
                        'share_paws','group_announcement']) k
    union select distinct kind from public.group_notify_outbox
    -- alle Werte, die die bisherige Prüfung erlaubt (auch noch ungenutzte)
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

-- Darf p_user in p_group Mitteilungen senden? Leitung oder aktive Trainer:in, Gruppe offen.
create or replace function public.group_chat_can_announce(p_group uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce((
    select g.ended_at is null and (
      g.owner_id = p_user
      or exists (select 1 from public.training_private_members m
                 where m.group_id = g.id and m.user_id = p_user and m.left_at is null
                   and (m.role = 'organizer' or m.is_trainer)))
    from public.training_private_groups g where g.id = p_group), false);
$$;
revoke all on function public.group_chat_can_announce(uuid, uuid) from public, anon, authenticated;

-- Wie viele Personen (ohne Absender:in) haben die Nachricht gesehen / könnten sie sehen.
create or replace function public.group_chat_read_counts(m public.group_chat_messages)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  with people as (
    select g.owner_id as user_id from public.training_private_groups g where g.id = m.group_id
    union
    select pm.user_id from public.training_private_members pm where pm.group_id = m.group_id and pm.left_at is null
  )
  select jsonb_build_object(
    'read_count', (select count(*) from people p join public.group_chat_reads r
                   on r.group_id = m.group_id and r.user_id = p.user_id
                   where p.user_id is distinct from m.sender_id and r.last_read_at >= m.created_at),
    'reader_total', (select count(*) from people p where p.user_id is distinct from m.sender_id));
$$;
revoke all on function public.group_chat_read_counts(public.group_chat_messages) from public, anon, authenticated;

-- Nachricht als JSON (ersetzt die Fassung aus 20261207120000; alle Felder bleiben).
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
    'sender_name', case when m.sender_id is null then null else m.sender_name end,
    'sender_deleted', m.sender_id is null,
    'sender_is_leader', coalesce(public.group_chat_role(m.group_id, m.sender_id) = 'leader', false),
    'sender_is_trainer', coalesce((select pm.is_trainer from public.training_private_members pm
                                   where pm.group_id = m.group_id and pm.user_id = m.sender_id and pm.left_at is null), false),
    'mine', m.sender_id = p_viewer,
    'body', case when m.withdrawn_at is null and m.hidden_at is null then m.body end,
    'state', case when m.withdrawn_at is not null then 'withdrawn' when m.hidden_at is not null then 'hidden' else 'visible' end,
    'created_at', m.created_at,
    'kind', m.kind,
    'title', case when m.withdrawn_at is null and m.hidden_at is null then m.title end,
    'pinned_until', case when m.withdrawn_at is null and m.hidden_at is null then m.pinned_until end,
    'broadcast_count', m.broadcast_count)
  || case when m.kind = 'announcement' and (m.sender_id = p_viewer or public.group_chat_can_announce(m.group_id, p_viewer))
          then public.group_chat_read_counts(m) else '{}'::jsonb end;
$$;
revoke all on function public.group_chat_message_json(public.group_chat_messages, uuid) from public, anon, authenticated;

-- ── Funktionen für die App ──────────────────────────────────────────────────

-- Wie bisher; neu: can_announce und pinned (angeheftete, sichtbare Mitteilungen, neueste zuerst).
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
    'can_announce', public.group_chat_can_announce(p_group, v_uid),
    'pinned', coalesce((
      select jsonb_agg(public.group_chat_message_json(m, v_uid) order by m.created_at desc)
      from (
        select * from public.group_chat_messages m
        where m.group_id = p_group and m.kind = 'announcement'
          and m.pinned_until > clock_timestamp()
          and m.withdrawn_at is null and m.hidden_at is null
          and not public.group_chat_blocked(v_uid, m.sender_id)
        order by m.created_at desc
        limit 3
      ) m
    ), '[]'::jsonb),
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

-- Mitteilung an bis zu 10 Gruppen. Ergebnis:
--   { broadcast_id, sent: [{group_id, message}], skipped: [{group_id, reason}] }
--   oder { error: 'invalid' | 'rate_limited' | 'no_access' }.
-- Gruppen, in denen die Person nicht senden darf, werden übersprungen ('no_access'/'closed').
create or replace function public.group_announce(
  p_groups uuid[], p_title text, p_body text, p_pinned_until timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid    uuid := auth.uid();
  v_title  text := btrim(coalesce(p_title, ''));
  v_body   text := btrim(coalesce(p_body, ''));
  v_groups uuid[];
  v_bid    uuid := gen_random_uuid();
  v_ok     uuid[] := '{}';
  v_sent   jsonb := '[]';
  v_skip   jsonb := '[]';
  v_name   text;
  v_msg    public.group_chat_messages%rowtype;
  g        uuid;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select array_agg(distinct x) into v_groups from unnest(coalesce(p_groups, '{}')) x where x is not null;
  if v_groups is null or cardinality(v_groups) < 1 or cardinality(v_groups) > 10
     or length(v_title) < 1 or length(v_title) > 80
     or length(v_body) < 1 or length(v_body) > 2000
     or (p_pinned_until is not null and (p_pinned_until <= clock_timestamp()
                                         or p_pinned_until > clock_timestamp() + interval '31 days')) then
    return jsonb_build_object('error', 'invalid');
  end if;
  -- Bremse: höchstens 10 Mitteilungs-Aufträge pro Stunde und Person.
  if (select count(distinct m.broadcast_id) from public.group_chat_messages m
      where m.sender_id = v_uid and m.kind = 'announcement'
        and m.created_at > clock_timestamp() - interval '1 hour') >= 10 then
    return jsonb_build_object('error', 'rate_limited');
  end if;

  foreach g in array v_groups loop
    if not exists (select 1 from public.training_private_groups x where x.id = g) or public.group_chat_role(g, v_uid) is null then
      v_skip := v_skip || jsonb_build_array(jsonb_build_object('group_id', g, 'reason', 'no_access'));
    elsif (select x.ended_at is not null from public.training_private_groups x where x.id = g) then
      v_skip := v_skip || jsonb_build_array(jsonb_build_object('group_id', g, 'reason', 'closed'));
    elsif not public.group_chat_can_announce(g, v_uid) then
      v_skip := v_skip || jsonb_build_array(jsonb_build_object('group_id', g, 'reason', 'no_access'));
    else
      v_ok := v_ok || g;
    end if;
  end loop;
  if cardinality(v_ok) = 0 then
    return jsonb_build_object('error', 'no_access', 'skipped', v_skip);
  end if;

  foreach g in array v_ok loop
    select coalesce(
      (select m.display_name from public.training_private_members m where m.group_id = g and m.user_id = v_uid),
      (select nullif(btrim(p.full_name), '') from public.profiles p where p.id = v_uid),
      (select p.username from public.profiles p where p.id = v_uid),
      '—') into v_name;
    insert into public.group_chat_messages
      (group_id, sender_id, sender_name, body, kind, title, pinned_until, broadcast_id, broadcast_count)
    values (g, v_uid, left(v_name, 60), v_body, 'announcement', v_title, p_pinned_until, v_bid, cardinality(v_ok))
    returning * into v_msg;
    insert into public.group_chat_reads (group_id, user_id, last_read_at)
    values (g, v_uid, v_msg.created_at)
    on conflict (group_id, user_id) do update set last_read_at = greatest(group_chat_reads.last_read_at, excluded.last_read_at);
    v_sent := v_sent || jsonb_build_array(jsonb_build_object('group_id', g, 'message', public.group_chat_message_json(v_msg, v_uid)));
  end loop;

  return jsonb_build_object('broadcast_id', v_bid, 'sent', v_sent, 'skipped', v_skip);
end;
$$;

-- Anheften beenden: Absender:in oder wer in der Gruppe Mitteilungen senden darf. true = erledigt.
create or replace function public.group_chat_unpin(p_message uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_uid uuid := auth.uid(); v_msg public.group_chat_messages%rowtype;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select * into v_msg from public.group_chat_messages where id = p_message;
  if v_msg.id is null or v_msg.kind <> 'announcement' then return false; end if;
  if v_msg.sender_id is distinct from v_uid and public.group_chat_role(v_msg.group_id, v_uid) is distinct from 'leader'
     and not public.group_chat_can_announce(v_msg.group_id, v_uid) then
    return false;
  end if;
  update public.group_chat_messages set pinned_until = null where id = p_message;
  return true;
end;
$$;

-- Gruppen für den Trainer Hub: alle Gruppen, in denen die Person Leitung oder
-- Trainer:in ist (auch beendete, damit nichts verschwindet). Neueste zuerst.
create or replace function public.trainer_hub_groups()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(x.j order by x.open desc, x.created_at desc)
    from (
      select g.ended_at is null as open, g.created_at, jsonb_build_object(
        'group_id', g.id,
        'title', g.title,
        'open', g.ended_at is null,
        'my_role', case when g.owner_id = v_uid then 'owner'
                        when me.role = 'organizer' then 'organizer' else 'trainer' end,
        'member_count', (select count(*) from public.training_private_members pm
                         where pm.group_id = g.id and pm.left_at is null),
        -- Nur für das Zusammenzählen im Empfänger-Wähler (wer in mehreren Gruppen ist,
        -- zählt einmal). Leitung und Trainer:innen sehen die Mitglieder ohnehin.
        'member_ids', coalesce((select jsonb_agg(pm.user_id order by pm.user_id) from public.training_private_members pm
                                where pm.group_id = g.id and pm.left_at is null and pm.user_id <> v_uid), '[]'::jsonb),
        'can_announce', public.group_chat_can_announce(g.id, v_uid),
        'unread', (
          select count(*)
          from public.group_chat_messages m
          left join public.group_chat_reads r on r.group_id = g.id and r.user_id = v_uid
          where m.group_id = g.id and m.sender_id is distinct from v_uid
            and m.withdrawn_at is null and m.hidden_at is null
            and (r.last_read_at is null or m.created_at > r.last_read_at)
            and not public.group_chat_blocked(v_uid, m.sender_id))) as j
      from public.training_private_groups g
      left join public.training_private_members me on me.group_id = g.id and me.user_id = v_uid and me.left_at is null
      where g.owner_id = v_uid
         or (me.user_id is not null and (me.role = 'organizer' or me.is_trainer))
    ) x
  ), '[]'::jsonb);
end;
$$;

-- ── Push ────────────────────────────────────────────────────────────────────
-- Ersetzt die Fassung aus 20261206140000. Normale Nachrichten unverändert
-- (höchstens eine pro Person und Gruppe alle 10 Minuten). Mitteilungen gehen
-- immer raus (eigene Art 'group_announcement', Titel «Mitteilung · Gruppe»),
-- respektieren aber den Schalter für Gruppenchats und Blockierungen.

create or replace function public.group_chat_notify_trigger()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_title text;
  v_text  text;
  v_ann   boolean := new.kind = 'announcement';
  r       record;
begin
  -- Eine Mitteilung verhindert nie das Senden.
  begin
    select g.title into v_title from public.training_private_groups g where g.id = new.group_id;
    v_text := left(regexp_replace(case when v_ann then coalesce(new.title, new.body) else new.body end, '\s+', ' ', 'g'), 80);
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
        and (v_ann or not exists (
          select 1 from public.group_notify_outbox o
          where o.user_id = u.user_id and o.kind = 'group_chat'
            and o.data->>'groupId' = new.group_id::text
            and o.created_at > clock_timestamp() - interval '10 minutes'))
    loop
      insert into public.group_notify_outbox (user_id, kind, title, body, data)
      values (
        r.user_id, case when v_ann then 'group_announcement' else 'group_chat' end,
        left(case when v_ann then
               case coalesce(r.locale, 'de-CH')
                 when 'fr-CH' then 'Annonce · ' when 'it-CH' then 'Comunicazione · '
                 when 'en' then 'Announcement · ' when 'en-GB' then 'Announcement · '
                 else 'Mitteilung · ' end
             else
               case coalesce(r.locale, 'de-CH')
                 when 'fr-CH' then 'Nouveau message · ' when 'it-CH' then 'Nuovo messaggio · '
                 when 'en' then 'New message · ' when 'en-GB' then 'New message · '
                 else 'Neue Nachricht · ' end
             end || coalesce(v_title, ''), 120),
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

revoke all on function public.group_announce(uuid[], text, text, timestamptz) from public, anon;
revoke all on function public.group_chat_unpin(uuid) from public, anon;
revoke all on function public.trainer_hub_groups() from public, anon;
grant execute on function public.group_announce(uuid[], text, text, timestamptz), public.group_chat_unpin(uuid),
  public.trainer_hub_groups() to authenticated;

commit;
