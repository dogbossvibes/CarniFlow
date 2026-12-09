-- Trainer Hub Stufe 3: «Training fällt aus» und Mini-Umfrage im Gruppenchat
-- (Mockup trainerhub/mockup-3-weitere-ideen.png, Freigabe der Nutzerin 2026-12-06).
--
-- Training fällt aus: Leitung sagt einen oder mehrere Trainingstage (training_private_plans,
-- Status published/started) in ihren Gruppen ab. Der Trainingstag wird wie bisher auf
-- 'cancelled' gesetzt (nichts gelöscht, Zusagen bleiben stehen), und jede betroffene
-- Gruppe bekommt eine Mitteilung im Gruppenchat mit Grund und den abgesagten Terminen.
-- Statt der allgemeinen Push «Trainingstag geändert» geht nur die Mitteilungs-Push raus
-- (die in derselben Transaktion entstandenen, noch nicht gesendeten Outbox-Zeilen
-- 'plan_changed' dieses Trainingstags werden verworfen).
--
-- Mini-Umfrage: eine Frage mit 2 bis 5 Antworten als eigene Nachricht (kind 'poll') im
-- Gruppenchat, an eine oder mehrere Gruppen. Wer in mehreren Gruppen ist, stimmt einmal ab.
-- Standard anonym: alle sehen nur Zahlen. Ohne «anonym» sehen Mitglieder die Namen der
-- Abstimmenden aus der eigenen Gruppe, nie aus fremden Gruppen.
--
-- Rein additiv:
--   * group_chat_messages.kind erlaubt zusätzlich 'poll'.
--   * neue Tabellen group_chat_polls, group_chat_poll_votes (RLS an, kein Direktzugriff).
--   * neue Funktionen group_poll_create, group_poll_vote, group_poll_close,
--     trainer_upcoming_trainings, trainer_cancel_trainings.
--   * group_chat_message_json und group_chat_notify_trigger werden ersetzt (Fassung aus
--     20261215120000 plus Feld 'poll' bzw. Push für Umfragen). Bisherige Felder bleiben.
-- Reihenfolge: nach 20261215120000_trainer_announcements.sql.

begin;

do $$ begin
  if to_regprocedure('public.group_announce(uuid[], text, text, timestamptz)') is null then
    raise exception 'Zuerst 20261215120000_trainer_announcements.sql ausführen';
  end if;
end $$;

-- ── Daten ───────────────────────────────────────────────────────────────────

alter table public.group_chat_messages drop constraint if exists group_chat_messages_kind_check;
alter table public.group_chat_messages add constraint group_chat_messages_kind_check
  check (kind in ('text', 'announcement', 'poll'));

create table if not exists public.group_chat_polls (
  message_id   uuid primary key references public.group_chat_messages(id) on delete cascade,
  broadcast_id uuid not null,
  options      text[] not null,
  anonymous    boolean not null default true,
  closes_at    timestamptz,
  created_at   timestamptz not null default clock_timestamp(),
  constraint group_chat_polls_options_check check (
    cardinality(options) between 2 and 5
    and array_position(options, null) is null)
);
create index if not exists group_chat_polls_broadcast_idx on public.group_chat_polls (broadcast_id);

-- Eine Stimme pro Person und Umfrage (über alle Gruppen derselben Umfrage).
create table if not exists public.group_chat_poll_votes (
  broadcast_id uuid not null,
  user_id      uuid not null references auth.users(id) on delete cascade,
  message_id   uuid not null references public.group_chat_polls(message_id) on delete cascade,
  option       smallint not null check (option between 1 and 5),
  voted_at     timestamptz not null default clock_timestamp(),
  primary key (broadcast_id, user_id)
);
create index if not exists group_chat_poll_votes_message_idx on public.group_chat_poll_votes (message_id);

alter table public.group_chat_polls enable row level security;
alter table public.group_chat_poll_votes enable row level security;
revoke all on table public.group_chat_polls, public.group_chat_poll_votes from public, anon, authenticated;
grant all on table public.group_chat_polls, public.group_chat_poll_votes to service_role;

-- ── Umfrage als JSON ────────────────────────────────────────────────────────

create or replace function public.group_chat_poll_json(m public.group_chat_messages, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  with p as (select * from public.group_chat_polls x where x.message_id = m.id),
  -- alle Personen der Gruppen dieser Umfrage (ohne Absender:in), doppelte einmal
  people as (
    select distinct u.user_id from p
    join public.group_chat_messages bm on bm.broadcast_id = p.broadcast_id and bm.kind = 'poll'
    cross join lateral (
      select g.owner_id as user_id from public.training_private_groups g where g.id = bm.group_id
      union
      select pm.user_id from public.training_private_members pm where pm.group_id = bm.group_id and pm.left_at is null
    ) u
    where u.user_id is distinct from m.sender_id),
  votes as (select v.* from p join public.group_chat_poll_votes v on v.broadcast_id = p.broadcast_id)
  select case when m.kind <> 'poll' or m.withdrawn_at is not null or m.hidden_at is not null
              or not exists (select 1 from p) then null
  else (select jsonb_build_object(
    'options', (
      select jsonb_agg(jsonb_build_object(
        'text', o.txt,
        'count', (select count(*) from votes v where v.option = o.n),
        -- Namen nur ohne «anonym» und nur aus derselben Gruppe wie diese Nachricht.
        'voters', case when p.anonymous then '[]'::jsonb else coalesce((
          select jsonb_agg(coalesce(pm.display_name, '—') order by v.voted_at)
          from votes v join public.training_private_members pm
            on pm.group_id = m.group_id and pm.user_id = v.user_id and pm.left_at is null
          where v.option = o.n), '[]'::jsonb) end)
        order by o.n)
      from unnest(p.options) with ordinality as o(txt, n)),
    'votes', (select count(*) from votes),
    'people', (select count(*) from people),
    'my_vote', (select v.option from votes v where v.user_id = p_viewer),
    'anonymous', p.anonymous,
    'closes_at', p.closes_at,
    'open', (p.closes_at is null or p.closes_at > clock_timestamp())
            and (select g.ended_at is null from public.training_private_groups g where g.id = m.group_id),
    'can_close', (m.sender_id = p_viewer or public.group_chat_can_announce(m.group_id, p_viewer))
                 and (p.closes_at is null or p.closes_at > clock_timestamp()))
    from p) end;
$$;
revoke all on function public.group_chat_poll_json(public.group_chat_messages, uuid) from public, anon, authenticated;

-- Wie 20261215120000, neu: Feld 'poll' (nur bei kind 'poll').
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
          then public.group_chat_read_counts(m) else '{}'::jsonb end
  || case when m.kind = 'poll' then jsonb_build_object('poll', public.group_chat_poll_json(m, p_viewer)) else '{}'::jsonb end;
$$;
revoke all on function public.group_chat_message_json(public.group_chat_messages, uuid) from public, anon, authenticated;

-- ── Mini-Umfrage ────────────────────────────────────────────────────────────

-- Umfrage an bis zu 10 Gruppen. Ergebnis wie group_announce:
--   { broadcast_id, sent: [{group_id, message}], skipped: [{group_id, reason}] }
--   oder { error: 'invalid' | 'rate_limited' | 'no_access' }.
create or replace function public.group_poll_create(
  p_groups uuid[], p_question text, p_options text[], p_anonymous boolean default true, p_closes_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid  uuid := auth.uid();
  v_q    text := btrim(coalesce(p_question, ''));
  v_opts text[];
  v_groups uuid[];
  v_bid  uuid := gen_random_uuid();
  v_ok   uuid[] := '{}';
  v_sent jsonb := '[]';
  v_skip jsonb := '[]';
  v_name text;
  v_msg  public.group_chat_messages%rowtype;
  g      uuid;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select array_agg(btrim(o) order by n) into v_opts
    from unnest(coalesce(p_options, '{}')) with ordinality as x(o, n) where length(btrim(coalesce(o, ''))) > 0;
  select array_agg(distinct x) into v_groups from unnest(coalesce(p_groups, '{}')) x where x is not null;
  if v_groups is null or cardinality(v_groups) < 1 or cardinality(v_groups) > 10
     or length(v_q) < 1 or length(v_q) > 200
     or v_opts is null or cardinality(v_opts) < 2 or cardinality(v_opts) > 5
     or exists (select 1 from unnest(v_opts) o where length(o) > 60)
     or (select count(distinct lower(o)) from unnest(v_opts) o) <> cardinality(v_opts)
     or (p_closes_at is not null and (p_closes_at <= clock_timestamp() or p_closes_at > clock_timestamp() + interval '31 days')) then
    return jsonb_build_object('error', 'invalid');
  end if;
  -- Bremse wie bei Mitteilungen: höchstens 10 Umfragen pro Stunde und Person.
  if (select count(distinct m.broadcast_id) from public.group_chat_messages m
      where m.sender_id = v_uid and m.kind = 'poll' and m.created_at > clock_timestamp() - interval '1 hour') >= 10 then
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
    insert into public.group_chat_messages (group_id, sender_id, sender_name, body, kind, broadcast_id, broadcast_count)
    values (g, v_uid, left(v_name, 60), v_q, 'poll', v_bid, cardinality(v_ok))
    returning * into v_msg;
    insert into public.group_chat_polls (message_id, broadcast_id, options, anonymous, closes_at)
    values (v_msg.id, v_bid, v_opts, coalesce(p_anonymous, true), p_closes_at);
    insert into public.group_chat_reads (group_id, user_id, last_read_at)
    values (g, v_uid, v_msg.created_at)
    on conflict (group_id, user_id) do update set last_read_at = greatest(group_chat_reads.last_read_at, excluded.last_read_at);
    v_sent := v_sent || jsonb_build_array(jsonb_build_object('group_id', g, 'message', public.group_chat_message_json(v_msg, v_uid)));
  end loop;

  return jsonb_build_object('broadcast_id', v_bid, 'sent', v_sent, 'skipped', v_skip);
end;
$$;

-- Abstimmen (p_option 1..n) oder Stimme zurücknehmen (null). Ergebnis: Nachricht als JSON
-- oder { error: 'not_found' | 'closed' | 'invalid' }.
create or replace function public.group_poll_vote(p_message uuid, p_option int)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_msg public.group_chat_messages%rowtype;
  v_poll public.group_chat_polls%rowtype;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select * into v_msg from public.group_chat_messages where id = p_message and kind = 'poll';
  if not found or public.group_chat_role(v_msg.group_id, v_uid) is null
     or v_msg.withdrawn_at is not null or v_msg.hidden_at is not null
     or public.group_chat_blocked(v_uid, v_msg.sender_id) then
    return jsonb_build_object('error', 'not_found');
  end if;
  select * into v_poll from public.group_chat_polls where message_id = p_message for update;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  if (v_poll.closes_at is not null and v_poll.closes_at <= clock_timestamp())
     or (select g.ended_at is not null from public.training_private_groups g where g.id = v_msg.group_id) then
    return jsonb_build_object('error', 'closed');
  end if;
  if p_option is null then
    delete from public.group_chat_poll_votes where broadcast_id = v_poll.broadcast_id and user_id = v_uid;
  elsif p_option < 1 or p_option > cardinality(v_poll.options) then
    return jsonb_build_object('error', 'invalid');
  else
    insert into public.group_chat_poll_votes (broadcast_id, user_id, message_id, option)
    values (v_poll.broadcast_id, v_uid, p_message, p_option)
    on conflict (broadcast_id, user_id) do update
      set option = excluded.option, message_id = excluded.message_id, voted_at = clock_timestamp();
  end if;
  return public.group_chat_message_json(v_msg, v_uid);
end;
$$;

-- Umfrage beenden (alle Gruppen derselben Umfrage): Absender:in oder wer Mitteilungen senden darf.
create or replace function public.group_poll_close(p_message uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_msg public.group_chat_messages%rowtype;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select * into v_msg from public.group_chat_messages where id = p_message and kind = 'poll';
  if not found or not (v_msg.sender_id = v_uid or public.group_chat_can_announce(v_msg.group_id, v_uid)) then
    return false;
  end if;
  update public.group_chat_polls set closes_at = clock_timestamp()
  where broadcast_id = v_msg.broadcast_id and (closes_at is null or closes_at > clock_timestamp());
  return true;
end;
$$;

-- ── Training fällt aus ──────────────────────────────────────────────────────

-- Kommende Trainingstage in Gruppen, die ich leite (Absagen möglich).
create or replace function public.trainer_upcoming_trainings()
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
    select jsonb_agg(jsonb_build_object(
      'plan_id', p.id, 'group_id', p.group_id, 'group_title', g.title, 'title', p.title,
      'starts_at', p.starts_at, 'status', p.status,
      'yes_count', (select count(*) from public.training_private_plan_entries e
                    where e.plan_id = p.id and e.removed_at is null and e.handler_response = 'yes'))
      order by p.starts_at, p.id)
    from public.training_private_plans p
    join public.training_private_groups g on g.id = p.group_id
    where p.status in ('published', 'started')
      and p.starts_at > clock_timestamp() - interval '12 hours'
      and p.starts_at < clock_timestamp() + interval '60 days'
      and public.training_private_manager(p.group_id, v_uid)
  ), '[]'::jsonb);
end;
$$;

-- Trainingstage absagen und je Gruppe eine Mitteilung senden.
-- Ergebnis: { cancelled, groups, broadcast_id } oder { error: 'invalid' | 'no_access' }.
create or replace function public.trainer_cancel_trainings(p_plans uuid[], p_title text, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid   uuid := auth.uid();
  v_title text := btrim(coalesce(p_title, ''));
  v_body  text := btrim(coalesce(p_body, ''));
  v_plans uuid[];
  v_done  uuid[] := '{}';
  v_bid   uuid := gen_random_uuid();
  v_groups uuid[];
  v_name  text;
  v_list  text;
  v_pin   timestamptz;
  v_msg   public.group_chat_messages%rowtype;
  v       public.training_private_plans%rowtype;
  p       uuid;
  g       uuid;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select array_agg(distinct x) into v_plans from unnest(coalesce(p_plans, '{}')) x where x is not null;
  if v_plans is null or cardinality(v_plans) < 1 or cardinality(v_plans) > 20
     or length(v_title) < 1 or length(v_title) > 80 or length(v_body) < 1 or length(v_body) > 1500 then
    return jsonb_build_object('error', 'invalid');
  end if;

  foreach p in array v_plans loop
    select * into v from public.training_private_plans where id = p for update;
    continue when not found or v.status not in ('published', 'started')
      or not public.training_private_manager(v.group_id, v_uid);
    update public.training_private_plans set status = 'cancelled', updated_at = clock_timestamp() where id = p;
    -- Die allgemeine Push «Trainingstag geändert» dieser Absage ersetzt die Mitteilung unten.
    -- Nur eben entstandene, nie gesendete Zeilen (Trainingstag ist gesperrt, also aus dieser Transaktion).
    delete from public.group_notify_outbox o
    where o.kind = 'plan_changed' and o.sent_at is null and o.data->>'planId' = p::text
      and o.created_at >= now();
    v_done := v_done || p;
  end loop;
  if cardinality(v_done) = 0 then return jsonb_build_object('error', 'no_access'); end if;

  select array_agg(distinct x.group_id) into v_groups from public.training_private_plans x where x.id = any (v_done);
  foreach g in array v_groups loop
    select string_agg('✕ ' || to_char(x.starts_at at time zone 'Europe/Zurich', 'DD.MM. HH24:MI') || ' · ' || x.title, E'\n' order by x.starts_at),
           max(x.starts_at)
      into v_list, v_pin
      from public.training_private_plans x where x.id = any (v_done) and x.group_id = g;
    select coalesce(
      (select m.display_name from public.training_private_members m where m.group_id = g and m.user_id = v_uid),
      (select nullif(btrim(pr.full_name), '') from public.profiles pr where pr.id = v_uid),
      '—') into v_name;
    insert into public.group_chat_messages
      (group_id, sender_id, sender_name, body, kind, title, pinned_until, broadcast_id, broadcast_count)
    values (g, v_uid, left(v_name, 60), left(v_body || E'\n\n' || v_list, 2000), 'announcement', v_title,
            least(greatest(v_pin, clock_timestamp()) + interval '12 hours', clock_timestamp() + interval '31 days'),
            v_bid, cardinality(v_groups))
    returning * into v_msg;
    insert into public.group_chat_reads (group_id, user_id, last_read_at)
    values (g, v_uid, v_msg.created_at)
    on conflict (group_id, user_id) do update set last_read_at = greatest(group_chat_reads.last_read_at, excluded.last_read_at);
  end loop;

  return jsonb_build_object('cancelled', cardinality(v_done), 'groups', cardinality(v_groups), 'broadcast_id', v_bid,
    'group_ids', to_jsonb(v_groups));
end;
$$;

-- ── Push ────────────────────────────────────────────────────────────────────
-- Wie 20261215120000, neu: Umfragen gehen wie Mitteilungen immer raus (Art
-- 'group_announcement', Titel «Umfrage · Gruppe», Text = Frage).

create or replace function public.group_chat_notify_trigger()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_title text;
  v_text  text;
  v_poll  boolean := new.kind = 'poll';
  v_ann   boolean := new.kind in ('announcement', 'poll');
  r       record;
begin
  -- Eine Mitteilung verhindert nie das Senden.
  begin
    select g.title into v_title from public.training_private_groups g where g.id = new.group_id;
    v_text := left(regexp_replace(case when new.kind = 'announcement' then coalesce(new.title, new.body) else new.body end, '\s+', ' ', 'g'), 80);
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
        left(case when v_poll then
               case coalesce(r.locale, 'de-CH')
                 when 'fr-CH' then 'Sondage · ' when 'it-CH' then 'Sondaggio · '
                 when 'en' then 'Poll · ' when 'en-GB' then 'Poll · '
                 else 'Umfrage · ' end
             when v_ann then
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

revoke all on function public.group_poll_create(uuid[], text, text[], boolean, timestamptz) from public, anon;
revoke all on function public.group_poll_vote(uuid, int) from public, anon;
revoke all on function public.group_poll_close(uuid) from public, anon;
revoke all on function public.trainer_upcoming_trainings() from public, anon;
revoke all on function public.trainer_cancel_trainings(uuid[], text, text) from public, anon;
grant execute on function public.group_poll_create(uuid[], text, text[], boolean, timestamptz), public.group_poll_vote(uuid, int),
  public.group_poll_close(uuid), public.trainer_upcoming_trainings(), public.trainer_cancel_trainings(uuid[], text, text)
  to authenticated;

commit;
