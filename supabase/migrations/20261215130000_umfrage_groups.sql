-- Trainer Hub Stufe 2: Terminumfrage an Gruppen, Frist, Erinnerung, Termin festlegen
-- (Mockup trainerhub/mockup-2-terminumfrage-gruppen.png, Freigabe der Nutzerin 2026-12-06).
--
-- Baut auf UMFRAGE_SETUP.sql und 20261114220000_umfrage_rls_hardening.sql auf.
-- Rein additiv:
--   * trainer_umfragen: neue Spalten titel, antwort_bis, plaetze, namen_sichtbar
--     (Standard aus), erinnerung (Standard aus), erinnert_at, festgelegt_termin_id,
--     festgelegt_at. Bestehende Umfragen bleiben unverändert (alles null/aus).
--   * umfrage_einladungen: Spalte via_group_id (über welche Gruppe eingeladen).
--   * neue Tabellen umfrage_gruppen (welche Gruppen eingeladen sind) und
--     umfrage_teilnahme (nach dem Festlegen: zugesagt / Warteliste / abgesagt).
--     Kein direkter Zugriff aus der App; alles über die Funktionen unten.
--   * group_notify_outbox.kind erlaubt zusätzlich 'umfrage' (bisherige Werte bleiben).
--   * zusätzliche RESTRICTIVE-Policies auf umfrage_antworten:
--       - Lesen roher Antworten nur noch eigene oder als Trainer:in. Die Übersicht
--         für Eingeladene kommt aus umfrage_results (Zahlen; Namen nur, wenn die
--         Trainer:in es erlaubt und nie aus fremden Gruppen).
--       - Antworten anlegen/ändern nur, solange die Umfrage offen, nicht
--         festgelegt und die Frist nicht abgelaufen ist.
--     Bestehende Antworten bleiben erhalten; nichts wird gelöscht.
--   * Funktionen umfrage_create_v2, umfrage_results, umfrage_festlegen,
--     umfrage_teilnahme_setzen, umfrage_erinnern, umfrage_auto_erinnern
--     (stündlich per pg_cron, falls vorhanden).
--
-- Rechte: Gruppen einladen darf, wer dort Mitteilungen senden darf
-- (group_chat_can_announce aus 20261215120000_trainer_announcements.sql).
-- Einzelne Personen wie bisher nur mit akzeptierter Verbindung.

begin;

do $$ begin
  if to_regclass('public.trainer_umfragen') is null or to_regclass('public.umfrage_einladungen') is null then
    raise exception 'Zuerst UMFRAGE_SETUP.sql und 20261114220000_umfrage_rls_hardening.sql ausführen';
  end if;
  if to_regprocedure('public.group_chat_can_announce(uuid,uuid)') is null then
    raise exception 'Zuerst 20261215120000_trainer_announcements.sql ausführen';
  end if;
end $$;

-- ── Daten ───────────────────────────────────────────────────────────────────

alter table public.trainer_umfragen add column if not exists titel text;
alter table public.trainer_umfragen add column if not exists antwort_bis timestamptz;
alter table public.trainer_umfragen add column if not exists plaetze integer;
alter table public.trainer_umfragen add column if not exists namen_sichtbar boolean not null default false;
alter table public.trainer_umfragen add column if not exists erinnerung boolean not null default false;
alter table public.trainer_umfragen add column if not exists erinnert_at timestamptz;
alter table public.trainer_umfragen add column if not exists festgelegt_termin_id uuid references public.umfrage_termine(id) on delete set null;
alter table public.trainer_umfragen add column if not exists festgelegt_at timestamptz;
do $c$ begin
  if not exists (select 1 from pg_constraint where conname = 'trainer_umfragen_titel_check') then
    alter table public.trainer_umfragen add constraint trainer_umfragen_titel_check check (titel is null or length(titel) between 1 and 80);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'trainer_umfragen_plaetze_check') then
    alter table public.trainer_umfragen add constraint trainer_umfragen_plaetze_check check (plaetze is null or plaetze between 1 and 200);
  end if;
end $c$;

alter table public.umfrage_einladungen add column if not exists via_group_id uuid;

create table if not exists public.umfrage_gruppen (
  umfrage_id uuid not null references public.trainer_umfragen(id) on delete cascade,
  group_id   uuid not null references public.training_private_groups(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  primary key (umfrage_id, group_id)
);

create table if not exists public.umfrage_teilnahme (
  umfrage_id uuid not null references public.trainer_umfragen(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  status     text not null check (status in ('zugesagt', 'warteliste', 'abgesagt')),
  position   integer not null default 0,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (umfrage_id, user_id)
);

alter table public.umfrage_gruppen enable row level security;
alter table public.umfrage_teilnahme enable row level security;
revoke all on public.umfrage_gruppen, public.umfrage_teilnahme from public, anon, authenticated;

do $c$
declare r record; kinds text[];
begin
  select array_agg(distinct k) into kinds from (
    select unnest(array['join_request','track_ready','track_searched','training_started',
                        'plan_published','plan_changed','plan_lay_turn','community_report','group_chat',
                        'share_paws','group_announcement','umfrage']) k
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

-- ── Zusätzliche Policies (RESTRICTIVE, nur verschärfend) ────────────────────

create or replace function public.umfrage_is_open(p_umfrage_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.trainer_umfragen u
    where u.id = p_umfrage_id and u.status = 'offen' and u.festgelegt_termin_id is null
      and (u.antwort_bis is null or u.antwort_bis > now()));
$$;
revoke all on function public.umfrage_is_open(uuid) from public, anon;
grant execute on function public.umfrage_is_open(uuid) to authenticated;

drop policy if exists umfrage_antworten_select_own_or_trainer on public.umfrage_antworten;
create policy umfrage_antworten_select_own_or_trainer on public.umfrage_antworten as restrictive for select to authenticated
  using (user_id = auth.uid() or public.umfrage_is_trainer(umfrage_id));
drop policy if exists umfrage_antworten_insert_open on public.umfrage_antworten;
create policy umfrage_antworten_insert_open on public.umfrage_antworten as restrictive for insert to authenticated
  with check (public.umfrage_is_open(umfrage_id));
drop policy if exists umfrage_antworten_update_open on public.umfrage_antworten;
create policy umfrage_antworten_update_open on public.umfrage_antworten as restrictive for update to authenticated
  using (public.umfrage_is_open(umfrage_id)) with check (public.umfrage_is_open(umfrage_id));

-- ── Hilfen ──────────────────────────────────────────────────────────────────

create or replace function public.umfrage_push(p_user uuid, p_title text, p_body text, p_umfrage uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  begin
    if exists (select 1 from public.profiles p where p.id = p_user and p.push_token is not null) then
      insert into public.group_notify_outbox (user_id, kind, title, body, data)
      values (p_user, 'umfrage', left(p_title, 120), left(p_body, 240),
              jsonb_build_object('type', 'umfrage', 'umfrage_id', p_umfrage));
    end if;
  exception when others then null;
  end;
end;
$$;
revoke all on function public.umfrage_push(uuid, text, text, uuid) from public, anon, authenticated;

-- Anzeigename einer Person aus Sicht der Umfrage: Name in einer der Umfrage-Gruppen, sonst Profil.
create or replace function public.umfrage_person_name(p_umfrage uuid, p_user uuid)
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    (select pm.display_name from public.training_private_members pm
       join public.umfrage_gruppen ug on ug.group_id = pm.group_id and ug.umfrage_id = p_umfrage
      where pm.user_id = p_user order by pm.joined_at limit 1),
    (select nullif(btrim(p.full_name), '') from public.profiles p where p.id = p_user),
    (select p.username from public.profiles p where p.id = p_user),
    '—');
$$;
revoke all on function public.umfrage_person_name(uuid, uuid) from public, anon, authenticated;

-- Nachrücken: freie Plätze mit der Warteliste füllen (älteste zuerst), mit Push.
create or replace function public.umfrage_nachruecken(p_umfrage uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_u public.trainer_umfragen%rowtype; v_free int; r record;
begin
  select * into v_u from public.trainer_umfragen where id = p_umfrage;
  if v_u.id is null or v_u.festgelegt_termin_id is null then return; end if;
  if v_u.plaetze is null then
    v_free := 1000000;
  else
    v_free := v_u.plaetze - (select count(*) from public.umfrage_teilnahme t where t.umfrage_id = p_umfrage and t.status = 'zugesagt');
  end if;
  for r in select t.user_id from public.umfrage_teilnahme t
            where t.umfrage_id = p_umfrage and t.status = 'warteliste'
            order by t.position, t.updated_at limit greatest(v_free, 0) loop
    update public.umfrage_teilnahme set status = 'zugesagt', updated_at = clock_timestamp()
     where umfrage_id = p_umfrage and user_id = r.user_id;
    perform public.umfrage_push(r.user_id, '✅ ' || coalesce(v_u.titel, 'Terminumfrage'),
      'Ein Platz ist frei geworden. Du bist dabei.', p_umfrage);
  end loop;
end;
$$;
revoke all on function public.umfrage_nachruecken(uuid) from public, anon, authenticated;

-- ── Funktionen für die App ──────────────────────────────────────────────────

-- Umfrage anlegen. p_request:
--   { titel, arten[], notiz, trainer_name, termine:[{datum:'YYYY-MM-DD', von:'HH:MM', bis, ort}],
--     group_ids[], user_ids[], antwort_bis (ISO|null), plaetze (int|null), namen_sichtbar, erinnerung }
-- Ergebnis: { umfrage_id, invited, skipped_groups:[...] } oder { error: 'invalid'|'no_recipients'|'rate_limited' }.
create or replace function public.umfrage_create_v2(p_request jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid    uuid := auth.uid();
  v_titel  text := nullif(btrim(coalesce(p_request->>'titel', '')), '');
  v_notiz  text := nullif(btrim(coalesce(p_request->>'notiz', '')), '');
  v_name   text := nullif(btrim(coalesce(p_request->>'trainer_name', '')), '');
  v_arten  text[];
  v_bis    timestamptz;
  v_pl     integer;
  v_id     uuid;
  v_groups uuid[];
  v_users  uuid[];
  v_skip   jsonb := '[]';
  v_ok     uuid[] := '{}';
  g        uuid;
  t        jsonb;
  v_count  integer;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if jsonb_typeof(p_request) is distinct from 'object' then return jsonb_build_object('error', 'invalid'); end if;
  -- Bremse: höchstens 20 neue Umfragen pro Tag.
  if (select count(*) from public.trainer_umfragen u where u.trainer_id = v_uid and u.created_at > now() - interval '1 day') >= 20 then
    return jsonb_build_object('error', 'rate_limited');
  end if;
  begin
    v_arten := coalesce(array(select jsonb_array_elements_text(coalesce(p_request->'arten', '[]'))), '{}');
    v_bis := nullif(p_request->>'antwort_bis', '')::timestamptz;
    v_pl := nullif(p_request->>'plaetze', '')::integer;
    v_groups := coalesce(array(select distinct x::uuid from jsonb_array_elements_text(coalesce(p_request->'group_ids', '[]')) x), '{}');
    v_users := coalesce(array(select distinct x::uuid from jsonb_array_elements_text(coalesce(p_request->'user_ids', '[]')) x), '{}');
  exception when others then
    return jsonb_build_object('error', 'invalid');
  end;
  if jsonb_typeof(p_request->'termine') is distinct from 'array'
     or jsonb_array_length(p_request->'termine') not between 1 and 10
     or (v_titel is not null and length(v_titel) > 80)
     or (v_notiz is not null and length(v_notiz) > 2000)
     or cardinality(v_arten) > 10
     or cardinality(v_groups) > 10 or cardinality(v_users) > 200
     or (v_pl is not null and v_pl not between 1 and 200)
     or (v_bis is not null and v_bis <= now()) then
    return jsonb_build_object('error', 'invalid');
  end if;
  if v_titel is null and cardinality(v_arten) = 0 then return jsonb_build_object('error', 'invalid'); end if;

  foreach g in array v_groups loop
    if public.group_chat_can_announce(g, v_uid) then v_ok := v_ok || g;
    else v_skip := v_skip || to_jsonb(g); end if;
  end loop;

  if v_name is null then
    select coalesce(nullif(btrim(p.full_name), ''), p.username, '—') into v_name from public.profiles p where p.id = v_uid;
  end if;

  insert into public.trainer_umfragen (trainer_id, trainer_name, training_arten, notiz, titel, antwort_bis, plaetze, namen_sichtbar, erinnerung)
  values (v_uid, left(coalesce(v_name, '—'), 80), v_arten, v_notiz, v_titel, v_bis, v_pl,
          coalesce((p_request->>'namen_sichtbar')::boolean, false), coalesce((p_request->>'erinnerung')::boolean, false))
  returning id into v_id;

  for t in select * from jsonb_array_elements(p_request->'termine') loop
    begin
      insert into public.umfrage_termine (umfrage_id, datum, uhrzeit_von, uhrzeit_bis, ort)
      values (v_id, (t->>'datum')::date, (t->>'von')::time, coalesce(nullif(t->>'bis', ''), t->>'von')::time,
              left(nullif(btrim(coalesce(t->>'ort', '')), ''), 120));
    exception when others then
      raise exception using errcode = '22023', message = 'UMFRAGE_INVALID_DATE';
    end;
  end loop;

  foreach g in array v_ok loop
    insert into public.umfrage_gruppen (umfrage_id, group_id) values (v_id, g) on conflict do nothing;
  end loop;

  -- Einladungen: Gruppenmitglieder (ohne mich) und verbundene Einzelne, je Person einmal.
  insert into public.umfrage_einladungen (umfrage_id, user_id, via_group_id)
  select v_id, x.user_id, x.via_group_id from (
    select distinct on (pm.user_id) pm.user_id, pm.group_id as via_group_id
      from public.training_private_members pm
     where pm.group_id = any(v_ok) and pm.left_at is null and pm.user_id <> v_uid
     order by pm.user_id, pm.group_id
  ) x;
  insert into public.umfrage_einladungen (umfrage_id, user_id, via_group_id)
  select v_id, u, null from unnest(v_users) u
   where u <> v_uid
     and not exists (select 1 from public.umfrage_einladungen e where e.umfrage_id = v_id and e.user_id = u)
     and exists (select 1 from public.connections c where c.status = 'accepted'
                  and ((c.owner_user_id = v_uid and c.connected_user_id = u) or (c.connected_user_id = v_uid and c.owner_user_id = u)));

  select count(*) into v_count from public.umfrage_einladungen e where e.umfrage_id = v_id;
  if v_count = 0 then
    raise exception using errcode = 'P0001', message = 'UMFRAGE_NO_RECIPIENTS';
  end if;
  return jsonb_build_object('umfrage_id', v_id, 'invited', v_count, 'skipped_groups', v_skip);
exception
  when sqlstate 'P0001' then
    if sqlerrm = 'UMFRAGE_NO_RECIPIENTS' then return jsonb_build_object('error', 'no_recipients'); end if;
    raise;
  when sqlstate '22023' then
    return jsonb_build_object('error', 'invalid');
end;
$$;

-- Übersicht. Trainer:in: alle Personen mit Namen, Gruppen und Antworten.
-- Eingeladene: Zahlen pro Termin, eigene Antworten und Teilnahme; Namen nur, wenn
-- namen_sichtbar an ist, und nur von Personen aus einer gemeinsamen Umfrage-Gruppe.
create or replace function public.umfrage_results(p_umfrage uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_u   public.trainer_umfragen%rowtype;
  v_tr  boolean;
  v_my_groups uuid[];
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select * into v_u from public.trainer_umfragen where id = p_umfrage;
  if v_u.id is null then return null; end if;
  v_tr := v_u.trainer_id = v_uid;
  if not v_tr and not exists (select 1 from public.umfrage_einladungen e where e.umfrage_id = p_umfrage and e.user_id = v_uid) then
    return null;
  end if;
  select coalesce(array_agg(pm.group_id), '{}') into v_my_groups
    from public.training_private_members pm join public.umfrage_gruppen ug on ug.group_id = pm.group_id and ug.umfrage_id = p_umfrage
   where pm.user_id = v_uid and pm.left_at is null;

  return jsonb_build_object(
    'umfrage', jsonb_build_object(
      'id', v_u.id, 'titel', v_u.titel, 'trainer_name', v_u.trainer_name, 'arten', to_jsonb(v_u.training_arten),
      'notiz', v_u.notiz, 'status', v_u.status, 'antwort_bis', v_u.antwort_bis, 'plaetze', v_u.plaetze,
      'namen_sichtbar', v_u.namen_sichtbar, 'erinnerung', v_u.erinnerung, 'erinnert_at', v_u.erinnert_at,
      'festgelegt_termin_id', v_u.festgelegt_termin_id, 'festgelegt_at', v_u.festgelegt_at, 'created_at', v_u.created_at),
    'is_trainer', v_tr,
    'can_answer', not v_tr and public.umfrage_is_open(p_umfrage),
    'termine', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'datum', t.datum, 'von', to_char(t.uhrzeit_von, 'HH24:MI'), 'bis', to_char(t.uhrzeit_bis, 'HH24:MI'), 'ort', t.ort,
        'ja', (select count(*) from public.umfrage_antworten a where a.termin_id = t.id and a.antwort = 'ja'),
        'evtl', (select count(*) from public.umfrage_antworten a where a.termin_id = t.id and a.antwort = 'evtl'),
        'nein', (select count(*) from public.umfrage_antworten a where a.termin_id = t.id and a.antwort = 'nein'))
        order by t.datum, t.uhrzeit_von)
      from public.umfrage_termine t where t.umfrage_id = p_umfrage), '[]'),
    'mine', coalesce((select jsonb_object_agg(a.termin_id, a.antwort) from public.umfrage_antworten a
                      where a.umfrage_id = p_umfrage and a.user_id = v_uid), '{}'),
    'my_teilnahme', (select t.status from public.umfrage_teilnahme t where t.umfrage_id = p_umfrage and t.user_id = v_uid),
    'invited', (select count(*) from public.umfrage_einladungen e where e.umfrage_id = p_umfrage),
    'answered', (select count(distinct a.user_id) from public.umfrage_antworten a
                  join public.umfrage_einladungen e on e.umfrage_id = a.umfrage_id and e.user_id = a.user_id
                 where a.umfrage_id = p_umfrage),
    'teilnahme', jsonb_build_object(
      'zugesagt', (select count(*) from public.umfrage_teilnahme t where t.umfrage_id = p_umfrage and t.status = 'zugesagt'),
      'warteliste', (select count(*) from public.umfrage_teilnahme t where t.umfrage_id = p_umfrage and t.status = 'warteliste')),
    'groups', case when v_tr then coalesce((
      select jsonb_agg(jsonb_build_object('group_id', g.id, 'title', g.title) order by g.title)
      from public.umfrage_gruppen ug join public.training_private_groups g on g.id = ug.group_id
      where ug.umfrage_id = p_umfrage), '[]') else '[]' end,
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', e.user_id,
        'name', public.umfrage_person_name(p_umfrage, e.user_id),
        'group_ids', case when v_tr then coalesce((select jsonb_agg(pm.group_id) from public.training_private_members pm
                                   join public.umfrage_gruppen ug on ug.group_id = pm.group_id and ug.umfrage_id = p_umfrage
                                  where pm.user_id = e.user_id and pm.left_at is null), '[]') else '[]' end,
        'answers', coalesce((select jsonb_object_agg(a.termin_id, a.antwort) from public.umfrage_antworten a
                              where a.umfrage_id = p_umfrage and a.user_id = e.user_id), '{}'),
        'teilnahme', case when v_tr then (select t.status from public.umfrage_teilnahme t where t.umfrage_id = p_umfrage and t.user_id = e.user_id) end)
        order by public.umfrage_person_name(p_umfrage, e.user_id))
      from public.umfrage_einladungen e
      where e.umfrage_id = p_umfrage
        and (v_tr or (v_u.namen_sichtbar and e.user_id <> v_uid and exists (
              select 1 from public.training_private_members pm
               where pm.user_id = e.user_id and pm.left_at is null and pm.group_id = any(v_my_groups))))), '[]'));
end;
$$;

-- Termin festlegen (nur Trainer:in). Zusagen ('ja') in Antwort-Reihenfolge bekommen
-- die Plätze, der Rest kommt auf die Warteliste. Alle Eingeladenen bekommen Bescheid.
create or replace function public.umfrage_festlegen(p_umfrage uuid, p_termin uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_u   public.trainer_umfragen%rowtype;
  v_t   public.umfrage_termine%rowtype;
  v_txt text;
  r     record;
  i     int := 0;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select * into v_u from public.trainer_umfragen where id = p_umfrage for update;
  if v_u.id is null or v_u.trainer_id <> v_uid then return jsonb_build_object('error', 'no_access'); end if;
  if v_u.festgelegt_termin_id is not null then return jsonb_build_object('error', 'already'); end if;
  select * into v_t from public.umfrage_termine where id = p_termin and umfrage_id = p_umfrage;
  if v_t.id is null then return jsonb_build_object('error', 'invalid'); end if;

  update public.trainer_umfragen set festgelegt_termin_id = v_t.id, festgelegt_at = clock_timestamp(), status = 'abgeschlossen'
   where id = p_umfrage;

  for r in select a.user_id from public.umfrage_antworten a
             join public.umfrage_einladungen e on e.umfrage_id = a.umfrage_id and e.user_id = a.user_id
            where a.termin_id = v_t.id and a.antwort = 'ja'
            group by a.user_id order by min(a.created_at), a.user_id loop
    i := i + 1;
    insert into public.umfrage_teilnahme (umfrage_id, user_id, status, position)
    values (p_umfrage, r.user_id, case when v_u.plaetze is null or i <= v_u.plaetze then 'zugesagt' else 'warteliste' end, i)
    on conflict (umfrage_id, user_id) do nothing;
  end loop;

  v_txt := to_char(v_t.datum, 'DD.MM.YYYY') || ' · ' || to_char(v_t.uhrzeit_von, 'HH24:MI') || coalesce(' · ' || v_t.ort, '');
  for r in select distinct e.user_id from public.umfrage_einladungen e where e.umfrage_id = p_umfrage and e.user_id <> v_uid loop
    perform public.umfrage_push(r.user_id, '📅 Termin steht: ' || coalesce(v_u.titel, array_to_string(v_u.training_arten, ', ')),
      v_txt || case (select t.status from public.umfrage_teilnahme t where t.umfrage_id = p_umfrage and t.user_id = r.user_id)
                 when 'zugesagt' then ' · Du bist dabei.' when 'warteliste' then ' · Du bist auf der Warteliste.' else '' end,
      p_umfrage);
  end loop;
  return jsonb_build_object('ok', true,
    'zugesagt', (select count(*) from public.umfrage_teilnahme t where t.umfrage_id = p_umfrage and t.status = 'zugesagt'),
    'warteliste', (select count(*) from public.umfrage_teilnahme t where t.umfrage_id = p_umfrage and t.status = 'warteliste'));
end;
$$;

-- Nach dem Festlegen zu- oder absagen (Eingeladene). Bei Absage rückt die Warteliste nach.
create or replace function public.umfrage_teilnahme_setzen(p_umfrage uuid, p_zusage boolean)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_u   public.trainer_umfragen%rowtype;
  v_old text;
  v_new text;
  v_pos int;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select * into v_u from public.trainer_umfragen where id = p_umfrage for update;
  if v_u.id is null or not exists (select 1 from public.umfrage_einladungen e where e.umfrage_id = p_umfrage and e.user_id = v_uid) then
    return jsonb_build_object('error', 'no_access');
  end if;
  if v_u.festgelegt_termin_id is null or p_zusage is null then return jsonb_build_object('error', 'invalid'); end if;
  select t.status into v_old from public.umfrage_teilnahme t where t.umfrage_id = p_umfrage and t.user_id = v_uid;

  if not p_zusage then
    v_new := 'abgesagt';
  elsif v_old in ('zugesagt', 'warteliste') then
    v_new := v_old;
  elsif v_u.plaetze is null or (select count(*) from public.umfrage_teilnahme t where t.umfrage_id = p_umfrage and t.status = 'zugesagt') < v_u.plaetze then
    v_new := 'zugesagt';
  else
    v_new := 'warteliste';
  end if;
  select coalesce(max(t.position), 0) + 1 into v_pos from public.umfrage_teilnahme t where t.umfrage_id = p_umfrage;
  insert into public.umfrage_teilnahme (umfrage_id, user_id, status, position)
  values (p_umfrage, v_uid, v_new, v_pos)
  on conflict (umfrage_id, user_id) do update set status = excluded.status,
    position = case when umfrage_teilnahme.status = excluded.status then umfrage_teilnahme.position else excluded.position end,
    updated_at = clock_timestamp();
  if v_old = 'zugesagt' and v_new = 'abgesagt' then
    perform public.umfrage_nachruecken(p_umfrage);
  end if;
  return jsonb_build_object('status', v_new);
end;
$$;

-- Erinnerung an alle, die noch nicht geantwortet haben (Trainer:in), höchstens alle 12 Stunden.
create or replace function public.umfrage_erinnern(p_umfrage uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_uid uuid := auth.uid(); v_u public.trainer_umfragen%rowtype; r record; n int := 0;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select * into v_u from public.trainer_umfragen where id = p_umfrage for update;
  if v_u.id is null or v_u.trainer_id <> v_uid then return jsonb_build_object('error', 'no_access'); end if;
  if not public.umfrage_is_open(p_umfrage) then return jsonb_build_object('error', 'closed'); end if;
  if v_u.erinnert_at is not null and v_u.erinnert_at > clock_timestamp() - interval '12 hours' then
    return jsonb_build_object('error', 'too_soon');
  end if;
  for r in select e.user_id from public.umfrage_einladungen e
            where e.umfrage_id = p_umfrage
              and not exists (select 1 from public.umfrage_antworten a where a.umfrage_id = p_umfrage and a.user_id = e.user_id) loop
    perform public.umfrage_push(r.user_id, '⏰ ' || coalesce(v_u.titel, 'Terminumfrage'),
      coalesce(v_u.trainer_name, 'Deine Trainer:in') || ' wartet noch auf deine Antwort.', p_umfrage);
    n := n + 1;
  end loop;
  update public.trainer_umfragen set erinnert_at = clock_timestamp() where id = p_umfrage;
  return jsonb_build_object('reminded', n);
end;
$$;

-- Automatische Erinnerung 24 Stunden vor der Frist (einmal, nur wenn eingeschaltet).
create or replace function public.umfrage_auto_erinnern()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare u record; r record; n int := 0;
begin
  for u in select * from public.trainer_umfragen x
            where x.erinnerung and x.erinnert_at is null and x.status = 'offen' and x.festgelegt_termin_id is null
              and x.antwort_bis > now() and x.antwort_bis <= now() + interval '24 hours'
            for update skip locked loop
    for r in select e.user_id from public.umfrage_einladungen e
              where e.umfrage_id = u.id
                and not exists (select 1 from public.umfrage_antworten a where a.umfrage_id = u.id and a.user_id = e.user_id) loop
      perform public.umfrage_push(r.user_id, '⏰ ' || coalesce(u.titel, 'Terminumfrage'),
        'Morgen endet die Frist. ' || coalesce(u.trainer_name, 'Deine Trainer:in') || ' wartet noch auf deine Antwort.', u.id);
      n := n + 1;
    end loop;
    update public.trainer_umfragen set erinnert_at = clock_timestamp() where id = u.id;
  end loop;
  return n;
end;
$$;
revoke all on function public.umfrage_auto_erinnern() from public, anon, authenticated;

do $cron$
begin
  if to_regclass('cron.job') is null then
    raise notice 'pg_cron fehlt: automatische Umfrage-Erinnerung nicht angelegt';
    return;
  end if;
  if not exists (select 1 from cron.job where jobname = 'anyvo-umfrage-erinnern-v1') then
    perform cron.schedule('anyvo-umfrage-erinnern-v1', '17 * * * *', 'select public.umfrage_auto_erinnern()');
  end if;
end;
$cron$;

revoke all on function public.umfrage_create_v2(jsonb) from public, anon;
revoke all on function public.umfrage_results(uuid) from public, anon;
revoke all on function public.umfrage_festlegen(uuid, uuid) from public, anon;
revoke all on function public.umfrage_teilnahme_setzen(uuid, boolean) from public, anon;
revoke all on function public.umfrage_erinnern(uuid) from public, anon;
grant execute on function public.umfrage_create_v2(jsonb), public.umfrage_results(uuid), public.umfrage_festlegen(uuid, uuid),
  public.umfrage_teilnahme_setzen(uuid, boolean), public.umfrage_erinnern(uuid) to authenticated;

commit;
