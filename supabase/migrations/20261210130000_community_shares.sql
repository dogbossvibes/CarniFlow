-- ============================================================================
-- 20261210130000_community_shares.sql
-- Community Spec 7, PR A1: Fortschritt teilen
-- (docs/specs/phase2/07-community-funktionen.md, Abschnitt 3, Entscheide E1,
-- E3, E10).
--
-- Rein additiv:
--   1. community_shares: geteilte Erfolge (Abzeichen, bestandene Prüfung,
--      Meilenstein). Pro Eintrag genau eine Zielgruppe: «Meine Kontakte»
--      (bestätigte Verbindung) oder eine Trainingsgruppe bzw. ein Verein
--      (Leitung und aktive Mitglieder). Nie öffentlich, nie für Fremde
--      (auch nicht über die Benutzernamen-Suche), keine Pinnwand.
--      Inhalt nur aus einer festen Liste von Schlüsseln (payload), dazu optional Hundename (≤ 60) und eigener Text
--      (≤ 280). Nie: Ort, Fährte, Wetter, Notizen, Richter:in, Verein der
--      Prüfung, Gesundheit, Fotos.
--   2. community_share_reactions: «Pfoten», eine pro Person und Karte.
--   3. community_share_user_state: zuletzt gesehen (Zähler in Anyvis) und
--      Zeitpunkt der letzten Pfoten-Sammelmitteilung.
--   4. community_word_filter: Wortliste für den eigenen Text; Pflege per SQL
--      (service_role). Treffer = nicht speichern, Hinweis in der App.
--      (Entscheid der Nutzerin 2026-12-04: keine offene Community. Die
--      Wortliste gehört deshalb zur privaten Community, nicht zu Funktion C.)
--   5. group_notify_settings.share_paws (Standard AUS, Entscheid E3) und
--      group_notify_outbox.kind 'share_paws' (alle bisherigen Arten bleiben).
--   6. Funktionen für die App (alle security definer, fester search_path):
--      community_share_create, community_share_withdraw, community_share_list,
--      community_share_react, community_share_hide, community_share_report,
--      community_share_mark_seen, community_share_paws_setting.
--   7. community_share_paws_digest(): höchstens eine Sammelmitteilung pro
--      Person und Tag für neue Pfoten (nur wer sie eingeschaltet hat).
--      Täglicher Job 17:05 UTC (nur mit pg_cron).
--   8. community_purge() aus G1 wird erweitert: 30 Tage nach dem Zurückziehen
--      oder Ausblenden werden Hundename und eigener Text einer Karte geleert,
--      ausser es gibt dazu eine offene Meldung oder eine Meldung mit keep.
--
-- Sichtbarkeit: Blockieren wirkt in beide Richtungen (contact_blocks). Wer die
-- Gruppe verlässt oder den Kontakt beendet, sieht die Karte nicht mehr.
-- Prüfungen: Die Karte wird auf dem Server aus dem eigenen Prüfungsbuch
-- gebaut (nur passed = true, nicht gelöscht). Punkte, Höchstpunkte und
-- Prädikat nur mit eigenem Schalter (Entscheid E10, Standard aus).
-- Notbremse: Neue Karten und Pfoten nur, wenn community_switches 'shares' an
-- ist. Zurückziehen, Ausblenden und Melden gehen immer.
--
-- Datenwirkung: Keine bestehende Zeile wird geändert oder gelöscht.
-- Prüfungsbuch, Hunde, Trainings, Chats, Kontakte und Meldungen bleiben
-- unberührt. Konto löschen löscht eigene Karten und Pfoten (cascade); Kopien
-- in Meldungen folgen der Aufbewahrung aus #386.
--
-- Anwendung: zuerst Staging; Production NUR mit ausdrücklicher Freigabe und
-- erst nach 20261210120000_community_foundation.sql (G1, PR #416).
-- ============================================================================

begin;

do $pre$
begin
  if to_regprocedure('public.community_switch_enabled(text)') is null
     or to_regprocedure('public.community_purge()') is null then
    raise exception 'Zuerst 20261210120000_community_foundation.sql (G1) ausführen';
  end if;
end
$pre$;

-- ── 1–3) Daten ──────────────────────────────────────────────────────────────

create table if not exists public.community_shares (
  id            uuid primary key default gen_random_uuid(),
  author_id     uuid not null references auth.users(id) on delete cascade,
  kind          text not null check (kind in ('badge', 'exam', 'milestone')),
  payload       jsonb not null,
  dog_name      text check (dog_name is null or length(dog_name) between 1 and 60),
  note          text check (note is null or length(note) between 1 and 280),
  audience      text not null check (audience in ('contacts', 'group')),
  group_id      uuid references public.training_private_groups(id) on delete cascade,
  created_at    timestamptz not null default clock_timestamp(),
  withdrawn_at  timestamptz,
  hidden_at     timestamptz,
  hidden_by     uuid references auth.users(id) on delete set null,
  purged_at     timestamptz,
  constraint community_shares_audience_group check ((audience = 'group') = (group_id is not null)),
  constraint community_shares_payload_shape check (
    jsonb_typeof(payload) = 'object'
    and length(payload::text) <= 1000
    and (payload ->> 'key') ~ '^(badge|exam|milestone):[A-Za-z0-9_.:-]{1,100}$'
    and (payload - array['key', 'badge_id', 'tier', 'date', 'exam_type', 'exam_label', 'exam_level',
                         'points', 'max_points', 'rating', 'milestone_id', 'count']) = '{}'::jsonb)
);
create unique index if not exists community_shares_active_key
  on public.community_shares (author_id, kind, (payload ->> 'key')) where withdrawn_at is null;
create index if not exists community_shares_author_idx on public.community_shares (author_id, created_at desc);
create index if not exists community_shares_group_idx
  on public.community_shares (group_id, created_at desc) where group_id is not null;
create index if not exists community_shares_purge_idx
  on public.community_shares (coalesce(withdrawn_at, hidden_at))
  where purged_at is null and (withdrawn_at is not null or hidden_at is not null);

create table if not exists public.community_share_reactions (
  share_id   uuid not null references public.community_shares(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  primary key (share_id, user_id)
);
create index if not exists community_share_reactions_user_idx on public.community_share_reactions (user_id);
create index if not exists community_share_reactions_created_idx on public.community_share_reactions (created_at);

create table if not exists public.community_share_user_state (
  user_id         uuid primary key references auth.users(id) on delete cascade,
  last_seen_at    timestamptz,
  paws_digest_at  timestamptz
);

create table if not exists public.community_word_filter (
  term  text primary key check (length(btrim(term)) between 1 and 60),
  level text not null default 'block' check (level in ('block', 'review'))
);

alter table public.community_shares enable row level security;
alter table public.community_share_reactions enable row level security;
alter table public.community_share_user_state enable row level security;
alter table public.community_word_filter enable row level security;
revoke all on table public.community_shares, public.community_share_reactions,
  public.community_share_user_state, public.community_word_filter from public, anon, authenticated;
grant all on table public.community_shares, public.community_share_reactions,
  public.community_share_user_state, public.community_word_filter to service_role;

-- ── 5) Mitteilungen: Schalter (Standard aus) und neue Art ───────────────────

alter table public.group_notify_settings add column if not exists share_paws boolean not null default false;

do $c$
declare r record; kinds text[];
begin
  select array_agg(distinct k) into kinds from (
    select unnest(array['join_request','track_ready','track_searched','training_started',
                        'plan_published','plan_changed','plan_lay_turn','community_report','group_chat',
                        'share_paws']) k
    union select distinct kind from public.group_notify_outbox
  ) x;
  for r in select c.conname from pg_constraint c where c.conrelid = 'public.group_notify_outbox'::regclass and c.contype = 'c'
             and pg_get_constraintdef(c.oid) ilike '%kind%' loop
    execute format('alter table public.group_notify_outbox drop constraint %I', r.conname);
  end loop;
  execute format('alter table public.group_notify_outbox add constraint group_notify_outbox_kind_check check (kind = any (%L::text[]))', kinds);
end $c$;

-- ── Hilfen (nicht aus der App aufrufbar) ────────────────────────────────────

-- true = Text enthält ein Wort oder eine Wortfolge aus der Wortliste.
-- Satzzeichen und Leerraum zählen als Trenner; Gross-/Kleinschreibung egal.
create or replace function public.community_text_blocked(p_text text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select p_text is not null and exists (
    select 1 from public.community_word_filter f
    where strpos(
            ' ' || btrim(regexp_replace(lower(p_text), '[[:punct:][:space:]]+', ' ', 'g')) || ' ',
            ' ' || btrim(regexp_replace(lower(f.term), '[[:punct:][:space:]]+', ' ', 'g')) || ' ') > 0);
$$;
revoke all on function public.community_text_blocked(text) from public, anon, authenticated;

-- Datum JJJJ-MM-TT, nicht in der Zukunft. Sonst null.
create or replace function public.community_share_date(p_text text)
returns date
language plpgsql
stable
set search_path = pg_catalog, public
as $$
declare v date;
begin
  if p_text is null or p_text !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if;
  v := p_text::date;
  if v > current_date + 1 or v < date '2000-01-01' then return null; end if;
  return v;
exception when others then
  return null;
end;
$$;
revoke all on function public.community_share_date(text) from public, anon, authenticated;

-- Darf p_viewer die Karte sehen? Eigene immer (ausser zurückgezogen).
-- Ausgeblendete Gruppenkarten sieht nur die Leitung der Gruppe.
create or replace function public.community_share_can_see(s public.community_shares, p_viewer uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select p_viewer is not null and s.withdrawn_at is null and (
    s.author_id = p_viewer
    or (
      not public.contact_is_blocked(p_viewer, s.author_id)
      and case s.audience
        when 'contacts' then
          s.hidden_at is null and exists (
            select 1 from public.connections c
            where c.status = 'accepted'
              and ((c.owner_user_id = p_viewer and c.connected_user_id = s.author_id)
                or (c.owner_user_id = s.author_id and c.connected_user_id = p_viewer)))
        when 'group' then
          public.group_chat_role(s.group_id, s.author_id) is not null
          and case public.group_chat_role(s.group_id, p_viewer)
                when 'leader' then true
                when 'member' then s.hidden_at is null
                else false end
        else false end));
$$;
revoke all on function public.community_share_can_see(public.community_shares, uuid) from public, anon, authenticated;

create or replace function public.community_share_json(s public.community_shares, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'id', s.id,
    'kind', s.kind,
    'payload', s.payload,
    'dog_name', s.dog_name,
    'note', s.note,
    'audience', s.audience,
    'group_id', s.group_id,
    'group_title', (select g.title from public.training_private_groups g where g.id = s.group_id),
    'author_id', s.author_id,
    'author_name', coalesce(
      (select nullif(btrim(m.display_name), '') from public.training_private_members m
        where s.group_id is not null and m.group_id = s.group_id and m.user_id = s.author_id),
      (select nullif(btrim(p.full_name), '') from public.profiles p where p.id = s.author_id),
      (select p.username from public.profiles p where p.id = s.author_id),
      '—'),
    'mine', s.author_id = p_viewer,
    'state', case when s.hidden_at is not null then 'hidden' else 'visible' end,
    'can_hide', s.audience = 'group' and public.group_chat_role(s.group_id, p_viewer) = 'leader',
    'paws', (select count(*) from public.community_share_reactions r
              where r.share_id = s.id and not public.contact_is_blocked(p_viewer, r.user_id)),
    'pawed', exists (select 1 from public.community_share_reactions r where r.share_id = s.id and r.user_id = p_viewer),
    'created_at', s.created_at);
$$;
revoke all on function public.community_share_json(public.community_shares, uuid) from public, anon, authenticated;

-- ── 6) Funktionen für die App ───────────────────────────────────────────────

-- Neue Karte. Ergebnis {share: …} oder {error: code}. Codes: 'disabled',
-- 'invalid', 'no_access', 'closed', 'not_found', 'already_shared',
-- 'rate_limited', 'blocked_word'.
--   badge:     p_payload {badge_id, tier (1–3), date}
--   milestone: p_payload {milestone_id, count, date}
--   exam:      p_payload {exam_id (client_local_id), show_points}; der Server
--              liest Art, Stufe, Datum (und nur mit show_points Punkte und
--              Prädikat) aus dem eigenen Prüfungsbuch. Hundename: wenn
--              p_dog_name gesetzt ist, der Name des Hundes aus der Prüfung.
create or replace function public.community_share_create(
  p_kind text, p_payload jsonb, p_audience text, p_group uuid default null,
  p_dog_name text default null, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid     uuid := auth.uid();
  v_note    text := nullif(btrim(coalesce(p_note, '')), '');
  v_dog     text := nullif(btrim(coalesce(p_dog_name, '')), '');
  v_id      text;
  v_num     text;
  v_date    date;
  v_payload jsonb;
  v_exam    record;
  v_open    boolean;
  v_share   public.community_shares%rowtype;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if not public.community_switch_enabled('shares') then return jsonb_build_object('error', 'disabled'); end if;

  if coalesce(length(v_note), 0) > 280 or coalesce(length(v_dog), 0) > 60
     or p_audience is null or p_audience not in ('contacts', 'group')
     or (p_audience = 'group') <> (p_group is not null)
     or p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    return jsonb_build_object('error', 'invalid');
  end if;

  if p_audience = 'group' then
    if public.group_chat_role(p_group, v_uid) is null then return jsonb_build_object('error', 'no_access'); end if;
    select g.ended_at is null into v_open from public.training_private_groups g where g.id = p_group;
    if not coalesce(v_open, false) then return jsonb_build_object('error', 'closed'); end if;
  end if;

  if p_kind = 'badge' then
    v_id := p_payload ->> 'badge_id';
    v_num := p_payload ->> 'tier';
    v_date := public.community_share_date(p_payload ->> 'date');
    if v_id is null or v_id !~ '^[A-Za-z][A-Za-z0-9]{0,39}$' or v_num is null or v_num !~ '^[1-3]$' or v_date is null then
      return jsonb_build_object('error', 'invalid');
    end if;
    v_payload := jsonb_build_object('key', 'badge:' || v_id || ':' || v_num,
      'badge_id', v_id, 'tier', v_num::int, 'date', v_date::text);
  elsif p_kind = 'milestone' then
    v_id := p_payload ->> 'milestone_id';
    v_num := p_payload ->> 'count';
    v_date := public.community_share_date(p_payload ->> 'date');
    if v_id is null or v_id !~ '^[A-Za-z][A-Za-z0-9]{0,39}$' or v_num is null or v_num !~ '^[1-9][0-9]{0,6}$' or v_date is null then
      return jsonb_build_object('error', 'invalid');
    end if;
    v_payload := jsonb_build_object('key', 'milestone:' || v_id || ':' || v_num,
      'milestone_id', v_id, 'count', v_num::int, 'date', v_date::text);
  elsif p_kind = 'exam' then
    v_id := p_payload ->> 'exam_id';
    if v_id is null or v_id !~ '^[A-Za-z0-9_.:-]{1,80}$' then return jsonb_build_object('error', 'invalid'); end if;
    select e.exam_type, e.exam_type_label, e.exam_level, e.exam_date, e.total_points, e.max_points, e.rating, d.name as dog
      into v_exam
      from public.dog_exam_results e
      join public.dogs d on d.id = e.dog_id
     where e.owner_id = v_uid and e.client_local_id = v_id
       and e.deleted_at is null and e.passed is true;
    if not found then return jsonb_build_object('error', 'not_found'); end if;
    v_payload := jsonb_build_object('key', 'exam:' || v_id,
      'exam_type', v_exam.exam_type, 'exam_label', v_exam.exam_type_label,
      'exam_level', v_exam.exam_level, 'date', v_exam.exam_date::text);
    if (p_payload ->> 'show_points') = 'true' then
      v_payload := v_payload || jsonb_build_object('points', v_exam.total_points,
        'max_points', v_exam.max_points, 'rating', v_exam.rating);
    end if;
    if v_dog is not null then v_dog := nullif(left(btrim(coalesce(v_exam.dog, '')), 60), ''); end if;
  else
    return jsonb_build_object('error', 'invalid');
  end if;
  v_payload := jsonb_strip_nulls(v_payload);

  if public.community_text_blocked(v_note) or public.community_text_blocked(v_dog) then
    return jsonb_build_object('error', 'blocked_word');
  end if;

  if (select count(*) from public.community_shares s
      where s.author_id = v_uid and s.created_at > clock_timestamp() - interval '1 day') >= 10 then
    return jsonb_build_object('error', 'rate_limited');
  end if;

  if exists (select 1 from public.community_shares s
             where s.author_id = v_uid and s.kind = p_kind and s.withdrawn_at is null
               and s.payload ->> 'key' = v_payload ->> 'key') then
    return jsonb_build_object('error', 'already_shared');
  end if;

  begin
    insert into public.community_shares (author_id, kind, payload, dog_name, note, audience, group_id)
    values (v_uid, p_kind, v_payload, v_dog, v_note, p_audience, p_group)
    returning * into v_share;
  exception when unique_violation then
    return jsonb_build_object('error', 'already_shared');
  end;

  return jsonb_build_object('share', public.community_share_json(v_share, v_uid));
end;
$$;

-- Eigene Karte zurückziehen («Nicht mehr teilen»), per ID oder per Schlüssel
-- (z. B. 'exam:<id>' beim Löschen einer Prüfung). true = erledigt.
create or replace function public.community_share_withdraw(p_share uuid default null, p_key text default null)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if p_share is null and p_key is null then return false; end if;
  update public.community_shares s set withdrawn_at = clock_timestamp()
   where s.author_id = v_uid and s.withdrawn_at is null
     and (p_share is null or s.id = p_share)
     and (p_key is null or s.payload ->> 'key' = p_key);
  return found;
end;
$$;

-- Karten lesen, neueste zuerst; p_before blättert zurück.
--   'feed':  Karten anderer (Kontakte und eigene Gruppen) für «Neuigkeiten»,
--            dazu 'unseen' = neue Karten seit dem letzten Ansehen (max. 99).
--   'group': Karten einer Gruppe (Leitung sieht auch ausgeblendete).
--   'mine':  eigene, nicht zurückgezogene Karten («Ich teile»).
-- null = unbekannter Bereich oder kein Zugang zur Gruppe.
create or replace function public.community_share_list(
  p_scope text, p_group uuid default null, p_before timestamptz default null, p_limit int default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid   uuid := auth.uid();
  v_limit int := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_seen  timestamptz;
  v_role  text;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;

  if p_scope = 'mine' then
    return jsonb_build_object('items', coalesce((
      select jsonb_agg(public.community_share_json(s, v_uid) order by s.created_at desc)
      from (
        select * from public.community_shares s
        where s.author_id = v_uid and s.withdrawn_at is null
          and (p_before is null or s.created_at < p_before)
        order by s.created_at desc limit v_limit
      ) s), '[]'::jsonb));
  end if;

  if p_scope = 'group' then
    v_role := public.group_chat_role(p_group, v_uid);
    if p_group is null or v_role is null then return null; end if;
    return jsonb_build_object('role', v_role, 'items', coalesce((
      select jsonb_agg(public.community_share_json(s, v_uid) order by s.created_at desc)
      from (
        select * from public.community_shares s
        where s.group_id = p_group and s.audience = 'group'
          and (p_before is null or s.created_at < p_before)
          and public.community_share_can_see(s, v_uid)
        order by s.created_at desc limit v_limit
      ) s), '[]'::jsonb));
  end if;

  if p_scope = 'feed' then
    select u.last_seen_at into v_seen from public.community_share_user_state u where u.user_id = v_uid;
    return jsonb_build_object(
      'unseen', (
        select count(*) from (
          select 1 from public.community_shares s
          where s.author_id <> v_uid and s.withdrawn_at is null and s.hidden_at is null
            and (v_seen is null or s.created_at > v_seen)
            and public.community_share_can_see(s, v_uid)
          limit 99) x),
      'items', coalesce((
        select jsonb_agg(public.community_share_json(s, v_uid) order by s.created_at desc)
        from (
          select * from public.community_shares s
          where s.author_id <> v_uid and s.withdrawn_at is null and s.hidden_at is null
            and (p_before is null or s.created_at < p_before)
            and public.community_share_can_see(s, v_uid)
          order by s.created_at desc limit v_limit
        ) s), '[]'::jsonb));
  end if;

  return null;
end;
$$;

-- Pfote geben (p_on = true) oder zurücknehmen. Ergebnis {paws, pawed} oder
-- {error: 'disabled' | 'not_found'}. Nicht für eigene Karten.
create or replace function public.community_share_react(p_share uuid, p_on boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid   uuid := auth.uid();
  v_share public.community_shares%rowtype;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select * into v_share from public.community_shares s where s.id = p_share;
  if v_share.id is null or v_share.author_id = v_uid or v_share.hidden_at is not null
     or not public.community_share_can_see(v_share, v_uid) then
    return jsonb_build_object('error', 'not_found');
  end if;
  if coalesce(p_on, true) then
    if not public.community_switch_enabled('shares') then return jsonb_build_object('error', 'disabled'); end if;
    insert into public.community_share_reactions (share_id, user_id) values (p_share, v_uid)
    on conflict (share_id, user_id) do nothing;
  else
    delete from public.community_share_reactions r where r.share_id = p_share and r.user_id = v_uid;
  end if;
  return jsonb_build_object(
    'paws', (select count(*) from public.community_share_reactions r
              where r.share_id = p_share and not public.contact_is_blocked(v_uid, r.user_id)),
    'pawed', coalesce(p_on, true));
end;
$$;

-- Leitung blendet eine Gruppenkarte aus (oder wieder ein). true = erledigt.
create or replace function public.community_share_hide(p_share uuid, p_hidden boolean default true)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_uid uuid := auth.uid(); v_group uuid;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select s.group_id into v_group from public.community_shares s
   where s.id = p_share and s.audience = 'group' and s.withdrawn_at is null;
  if v_group is null or public.group_chat_role(v_group, v_uid) is distinct from 'leader' then return false; end if;
  update public.community_shares
     set hidden_at = case when coalesce(p_hidden, true) then coalesce(hidden_at, clock_timestamp()) end,
         hidden_by = case when coalesce(p_hidden, true) then v_uid end
   where id = p_share;
  return true;
end;
$$;

-- Karte melden. Ergebnis wie community_report_submit: 'ok', 'invalid',
-- 'not_allowed', 'rate_limited'. Die Meldung speichert eine Kopie der Karte.
create or replace function public.community_share_report(
  p_share uuid, p_reason text, p_note text default null, p_also_block boolean default false)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid   uuid := auth.uid();
  v_share public.community_shares%rowtype;
  v_note  text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select * into v_share from public.community_shares s where s.id = p_share;
  if v_share.id is null or not public.community_share_can_see(v_share, v_uid) then return 'not_allowed'; end if;
  if v_share.author_id = v_uid
     or p_reason is null or p_reason not in ('harassment', 'spam', 'inappropriate', 'animal_welfare', 'other')
     or coalesce(length(v_note), 0) > 1000 then
    return 'invalid';
  end if;
  if (select count(*) from public.community_reports r
      where r.reporter_id = v_uid and r.created_at > now() - interval '1 day') >= 10 then
    return 'rate_limited';
  end if;
  insert into public.community_reports
    (reporter_id, reported_user_id, source, reason, note, group_id, content_id, context, also_blocked)
  values (v_uid, v_share.author_id, 'share', p_reason, v_note, v_share.group_id, v_share.id,
    jsonb_build_array(jsonb_build_object(
      'id', v_share.id, 'kind', v_share.kind, 'payload', v_share.payload, 'dog_name', v_share.dog_name,
      'note', v_share.note, 'audience', v_share.audience, 'created_at', v_share.created_at)),
    coalesce(p_also_block, false));
  if coalesce(p_also_block, false) then
    perform public.contact_block(v_share.author_id);
  end if;
  return 'ok';
end;
$$;

-- «Neuigkeiten» angesehen: Zähler in Anyvis zurücksetzen.
create or replace function public.community_share_mark_seen()
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  insert into public.community_share_user_state (user_id, last_seen_at) values (v_uid, clock_timestamp())
  on conflict (user_id) do update set last_seen_at = clock_timestamp();
end;
$$;

-- Pfoten-Sammelmitteilung: null liest, true/false setzt. Standard aus (E3).
create or replace function public.community_share_paws_setting(p_enabled boolean default null)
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
    update public.group_notify_settings set share_paws = p_enabled, updated_at = clock_timestamp() where user_id = v_uid;
  end if;
  select s.share_paws into v_on from public.group_notify_settings s where s.user_id = v_uid;
  return coalesce(v_on, false);
end;
$$;

-- ── 7) Pfoten-Sammelmitteilung (höchstens 1 pro Person und Tag) ─────────────

create or replace function public.community_share_paws_text(p_locale text, p_paws int, p_shares int, p_dog text)
returns jsonb
language sql
immutable
set search_path = pg_catalog, public
as $$
  select case coalesce(p_locale, 'de-CH')
    when 'gsw-CH' then jsonb_build_object('title', 'Pfote für dini Erfolg', 'body',
      p_paws || ' Pfote für ' || case when p_shares = 1 and p_dog is not null then 'de Erfolg vo ' || p_dog
        when p_shares = 1 then 'din teilte Erfolg' else 'dini teilte Erfolg' end || '.')
    when 'fr-CH' then jsonb_build_object('title', 'Des pattes pour tes réussites', 'body',
      p_paws || case when p_paws = 1 then ' patte pour ' else ' pattes pour ' end
        || case when p_shares = 1 and p_dog is not null then 'la réussite de ' || p_dog
           when p_shares = 1 then 'ta réussite partagée' else 'tes réussites partagées' end || '.')
    when 'it-CH' then jsonb_build_object('title', 'Zampe per i tuoi successi', 'body',
      p_paws || case when p_paws = 1 then ' zampa per ' else ' zampe per ' end
        || case when p_shares = 1 and p_dog is not null then 'il successo di ' || p_dog
           when p_shares = 1 then 'il tuo successo condiviso' else 'i tuoi successi condivisi' end || '.')
    when 'en-GB' then jsonb_build_object('title', 'Paws for your achievements', 'body',
      p_paws || case when p_paws = 1 then ' paw for ' else ' paws for ' end
        || case when p_shares = 1 and p_dog is not null then p_dog || '''s achievement'
           when p_shares = 1 then 'your shared achievement' else 'your shared achievements' end || '.')
    when 'en' then jsonb_build_object('title', 'Paws for your achievements', 'body',
      p_paws || case when p_paws = 1 then ' paw for ' else ' paws for ' end
        || case when p_shares = 1 and p_dog is not null then p_dog || '''s achievement'
           when p_shares = 1 then 'your shared achievement' else 'your shared achievements' end || '.')
    else jsonb_build_object('title', 'Pfoten für deine Erfolge', 'body',
      p_paws || case when p_paws = 1 then ' Pfote für ' else ' Pfoten für ' end
        || case when p_shares = 1 and p_dog is not null then 'den Erfolg von ' || p_dog
           when p_shares = 1 then 'deinen geteilten Erfolg' else 'deine geteilten Erfolge' end || '.')
  end;
$$;
revoke all on function public.community_share_paws_text(text, int, int, text) from public, anon, authenticated;

-- Zählt neue Pfoten seit der letzten Sammelmitteilung (höchstens 1 Tag zurück),
-- ohne eigene und ohne blockierte Personen. Nur wer share_paws eingeschaltet
-- hat und ein Push-Token besitzt. Nie zwei innerhalb von 20 Stunden.
create or replace function public.community_share_paws_digest()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
set lock_timeout to '1s'
as $$
declare r record; v_txt jsonb; v_sent integer := 0;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('anyvo-community-share-paws-v1', 0)) then
    return jsonb_build_object('skipped', true);
  end if;
  for r in
    select st.user_id, p.locale,
           count(*)::int as paws,
           count(distinct s.id)::int as shares,
           min(s.dog_name) as dog
      from public.group_notify_settings st
      join public.profiles p on p.id = st.user_id and p.push_token is not null
      left join public.community_share_user_state u on u.user_id = st.user_id
      join public.community_shares s on s.author_id = st.user_id and s.withdrawn_at is null and s.hidden_at is null
      join public.community_share_reactions x on x.share_id = s.id
     where st.share_paws
       and x.user_id <> st.user_id
       and x.created_at > greatest(coalesce(u.paws_digest_at, '-infinity'::timestamptz), clock_timestamp() - interval '1 day')
       and not public.contact_is_blocked(st.user_id, x.user_id)
       and (u.paws_digest_at is null or u.paws_digest_at < clock_timestamp() - interval '20 hours')
       and not exists (
         select 1 from public.group_notify_outbox o
         where o.user_id = st.user_id and o.kind = 'share_paws'
           and o.created_at > clock_timestamp() - interval '20 hours')
     group by st.user_id, p.locale
  loop
    v_txt := public.community_share_paws_text(r.locale, r.paws, r.shares, case when r.shares = 1 then r.dog end);
    insert into public.group_notify_outbox (user_id, kind, title, body, data)
    values (r.user_id, 'share_paws', left(v_txt ->> 'title', 120), left(v_txt ->> 'body', 240),
            jsonb_build_object('type', 'community_shares'));
    insert into public.community_share_user_state (user_id, paws_digest_at) values (r.user_id, clock_timestamp())
    on conflict (user_id) do update set paws_digest_at = clock_timestamp();
    v_sent := v_sent + 1;
  end loop;
  return jsonb_build_object('queued', v_sent);
end;
$$;
revoke all on function public.community_share_paws_digest() from public, anon, authenticated;
grant execute on function public.community_share_paws_digest() to service_role;

-- ── 8) Aufräumen (G1 erweitert, Regel 5 der Spec) ───────────────────────────

create or replace function public.community_purge()
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
 set lock_timeout to '1s'
as $function$
declare actions_removed integer; shares_cleared integer;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('anyvo-community-purge-v1',0)) then
  return jsonb_build_object('skipped',true);
 end if;

 delete from public.community_moderation_actions
  where not keep
    and created_at < now() - interval '6 months';
 get diagnostics actions_removed = row_count;

 -- Zurückgezogene oder ausgeblendete Karten: nach 30 Tagen Hundename und
 -- eigenen Text leeren, ausser bei offener Meldung oder Meldung mit keep.
 update public.community_shares s
    set note = null, dog_name = null, purged_at = now()
  where s.purged_at is null
    and coalesce(s.withdrawn_at, s.hidden_at) < now() - interval '30 days'
    and not exists (
      select 1 from public.community_reports r
      where r.source = 'share' and r.content_id = s.id
        and (r.status in ('open','in_review') or r.keep));
 get diagnostics shares_cleared = row_count;

 return jsonb_build_object('actions_removed',actions_removed,'shares_cleared',shares_cleared);
end $function$;
revoke all on function public.community_purge() from public, anon, authenticated;
grant execute on function public.community_purge() to service_role;

-- ── Rechte ──────────────────────────────────────────────────────────────────

revoke all on function public.community_share_create(text, jsonb, text, uuid, text, text) from public, anon;
revoke all on function public.community_share_withdraw(uuid, text) from public, anon;
revoke all on function public.community_share_list(text, uuid, timestamptz, int) from public, anon;
revoke all on function public.community_share_react(uuid, boolean) from public, anon;
revoke all on function public.community_share_hide(uuid, boolean) from public, anon;
revoke all on function public.community_share_report(uuid, text, text, boolean) from public, anon;
revoke all on function public.community_share_mark_seen() from public, anon;
revoke all on function public.community_share_paws_setting(boolean) from public, anon;
grant execute on function
  public.community_share_create(text, jsonb, text, uuid, text, text),
  public.community_share_withdraw(uuid, text),
  public.community_share_list(text, uuid, timestamptz, int),
  public.community_share_react(uuid, boolean),
  public.community_share_hide(uuid, boolean),
  public.community_share_report(uuid, text, text, boolean),
  public.community_share_mark_seen(),
  public.community_share_paws_setting(boolean)
  to authenticated;

-- ── Job (nur mit pg_cron; bestehende Jobs bleiben unverändert) ──────────────

do $cron$
begin
  if to_regclass('cron.job') is null then
    raise notice 'pg_cron fehlt: Pfoten-Sammelmitteilung nicht angelegt';
    return;
  end if;
  if not exists (select 1 from cron.job where jobname = 'anyvo-community-share-paws-v1') then
    perform cron.schedule('anyvo-community-share-paws-v1', '5 17 * * *',
      $job$set statement_timeout='30s'; select public.community_share_paws_digest();$job$);
  end if;
end
$cron$;

commit;
