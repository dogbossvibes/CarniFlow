-- Bilder im Gruppen- und Vereinschat (Mockup freigegeben 2026-12-12,
-- gruppenchat-bilder/mockup.png).
--
-- Bis zu 4 Bilder pro Nachricht, optional mit Text. Bilder liegen im privaten
-- Bucket group-chat-images unter <gruppe>/<absender>/<uuid>.jpg. Die App
-- verkleinert sie vorher und entfernt dabei Standort- und Kameradaten.
--
-- Lesen: nur Leitung und aktive Mitglieder der Gruppe, und nur solange die
-- Nachricht sichtbar ist (nicht zurückgezogen, nicht ausgeblendet, Absender:in
-- nicht blockiert). Die eigene Datei darf die Absender:in immer lesen.
-- Gelöscht wird nichts: Zurückziehen und Ausblenden machen das Bild nur
-- unsichtbar; für Meldungen bleibt es erhalten (wie der Text).
-- Die Leitung kann Bilder je Gruppe abschalten; bisherige Bilder bleiben.
--
-- Rein additiv:
--   * group_chat_messages.images (jsonb, null = keine Bilder),
--   * Text darf leer sein, wenn Bilder dabei sind (Prüfregel ersetzt, alle
--     vorhandenen Zeilen erfüllen sie weiterhin),
--   * training_private_groups.chat_images (Standard an),
--   * neuer privater Bucket + Leserechte/Hochladerechte (kein Ändern, kein Löschen),
--   * neue Funktionen group_chat_send_images, group_chat_image_settings,
--   * group_chat_message_json und der Push-Trigger liefern zusätzlich Bilder
--     bzw. «📷 Bild» als Vorschau. Ältere App-Versionen ignorieren das Feld
--     images und nutzen weiter group_chat_send (unverändert).

begin;

do $c$
begin
  if to_regprocedure('public.group_chat_poll_json(public.group_chat_messages, uuid)') is null then
    raise exception 'Zuerst 20261215140000_trainer_cancel_polls.sql ausführen';
  end if;
end $c$;

-- ── Daten ───────────────────────────────────────────────────────────────────

alter table public.group_chat_messages add column if not exists images jsonb;
alter table public.training_private_groups add column if not exists chat_images boolean not null default true;

-- Bisher: Text 1–2000 Zeichen. Neu: 0–2000 Zeichen, leer nur mit Bildern.
do $c$
declare r record;
begin
  for r in select c.conname from pg_constraint c
           where c.conrelid = 'public.group_chat_messages'::regclass and c.contype = 'c'
             and pg_get_constraintdef(c.oid) ilike '%length(body)%' loop
    execute format('alter table public.group_chat_messages drop constraint %I', r.conname);
  end loop;
  alter table public.group_chat_messages add constraint group_chat_messages_body_check
    check (length(body) <= 2000 and (length(body) >= 1 or images is not null));
  alter table public.group_chat_messages drop constraint if exists group_chat_messages_images_check;
  alter table public.group_chat_messages add constraint group_chat_messages_images_check
    check (images is null or (jsonb_typeof(images) = 'array' and jsonb_array_length(images) between 1 and 4));
end $c$;

-- ── Speicher ────────────────────────────────────────────────────────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('group-chat-images', 'group-chat-images', false, 10485760, array['image/jpeg'])
on conflict (id) do nothing;

-- Pfad <gruppe>/<absender>/<uuid>.jpg prüfen und zerlegen. null = ungültig.
create or replace function public.group_chat_image_path(p_name text)
returns table (group_id uuid, sender_id uuid)
language sql
immutable
set search_path = pg_catalog, public
as $$
  select split_part(p_name, '/', 1)::uuid, split_part(p_name, '/', 2)::uuid
  where p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$';
$$;
revoke all on function public.group_chat_image_path(text) from public, anon, authenticated;

-- Hochladen: eigene Ablage in einer offenen Gruppe mit Zugang, Bilder erlaubt.
create or replace function public.group_chat_image_can_upload(p_name text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce((
    select auth.uid() is not null and x.sender_id = auth.uid()
       and public.group_chat_role(x.group_id, auth.uid()) is not null
       and g.ended_at is null and g.chat_images
    from public.group_chat_image_path(p_name) x
    join public.training_private_groups g on g.id = x.group_id), false);
$$;

-- Lesen: eigene Datei, oder Bild einer sichtbaren Nachricht in einer Gruppe mit Zugang.
create or replace function public.group_chat_image_can_read(p_name text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce((
    select auth.uid() is not null and (
      x.sender_id = auth.uid()
      or (public.group_chat_role(x.group_id, auth.uid()) is not null
          and exists (
            select 1 from public.group_chat_messages m
            where m.group_id = x.group_id
              and m.images @> jsonb_build_array(jsonb_build_object('path', p_name))
              and m.withdrawn_at is null and m.hidden_at is null
              and not public.group_chat_blocked(auth.uid(), m.sender_id))))
    from public.group_chat_image_path(p_name) x), false);
$$;
revoke all on function public.group_chat_image_can_upload(text) from public, anon;
revoke all on function public.group_chat_image_can_read(text) from public, anon;
grant execute on function public.group_chat_image_can_upload(text), public.group_chat_image_can_read(text) to authenticated;

drop policy if exists group_chat_images_insert on storage.objects;
create policy group_chat_images_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'group-chat-images' and public.group_chat_image_can_upload(name));

drop policy if exists group_chat_images_read on storage.objects;
create policy group_chat_images_read on storage.objects for select to authenticated
  using (bucket_id = 'group-chat-images' and public.group_chat_image_can_read(name));

-- ── JSON ────────────────────────────────────────────────────────────────────

-- Wie 20261215140000, neu: Feld 'images' (nur solange sichtbar).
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
    'broadcast_count', m.broadcast_count,
    'images', case when m.withdrawn_at is null and m.hidden_at is null then m.images end,
    'has_images', m.images is not null)
  || case when m.kind = 'announcement' and (m.sender_id = p_viewer or public.group_chat_can_announce(m.group_id, p_viewer))
          then public.group_chat_read_counts(m) else '{}'::jsonb end
  || case when m.kind = 'poll' then jsonb_build_object('poll', public.group_chat_poll_json(m, p_viewer)) else '{}'::jsonb end;
$$;
revoke all on function public.group_chat_message_json(public.group_chat_messages, uuid) from public, anon, authenticated;

-- ── Funktionen für die App ──────────────────────────────────────────────────

-- Wie group_chat_send, zusätzlich 1–4 Bilder: [{path, w, h}]. Text darf dann leer sein.
-- Fehler im Feld 'error': 'no_access', 'closed', 'invalid', 'rate_limited', 'images_off'.
create or replace function public.group_chat_send_images(p_group uuid, p_body text, p_images jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid    uuid := auth.uid();
  v_body   text := btrim(coalesce(p_body, ''));
  v_name   text;
  v_open   boolean;
  v_on     boolean;
  v_images jsonb;
  v_count  int;
  v_msg    public.group_chat_messages%rowtype;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if public.group_chat_role(p_group, v_uid) is null then return jsonb_build_object('error', 'no_access'); end if;
  select g.ended_at is null, g.chat_images into v_open, v_on from public.training_private_groups g where g.id = p_group;
  if not v_open then return jsonb_build_object('error', 'closed'); end if;
  if not v_on then return jsonb_build_object('error', 'images_off'); end if;
  if length(v_body) > 2000 or p_images is null or jsonb_typeof(p_images) <> 'array'
     or jsonb_array_length(p_images) not between 1 and 4 then
    return jsonb_build_object('error', 'invalid');
  end if;

  -- Nur eigene, bereits hochgeladene Dateien dieser Gruppe; jede nur einmal.
  select count(distinct e->>'path'),
         jsonb_agg(jsonb_build_object('path', e->>'path',
           'w', least(greatest((e->>'w')::int, 1), 20000), 'h', least(greatest((e->>'h')::int, 1), 20000)) order by o)
    into v_count, v_images
  from jsonb_array_elements(p_images) with ordinality as t(e, o)
  where jsonb_typeof(e) = 'object'
    and coalesce(e->>'w', '') ~ '^[0-9]{1,5}$' and coalesce(e->>'h', '') ~ '^[0-9]{1,5}$'
    and exists (select 1 from public.group_chat_image_path(e->>'path') x where x.group_id = p_group and x.sender_id = v_uid)
    and exists (select 1 from storage.objects so where so.bucket_id = 'group-chat-images' and so.name = e->>'path');
  if v_count is distinct from jsonb_array_length(p_images) or jsonb_array_length(v_images) <> v_count then
    return jsonb_build_object('error', 'invalid');
  end if;

  if (select count(*) from public.group_chat_messages m
      where m.sender_id = v_uid and m.created_at > clock_timestamp() - interval '1 minute') >= 20 then
    return jsonb_build_object('error', 'rate_limited');
  end if;

  select coalesce(
    (select m.display_name from public.training_private_members m where m.group_id = p_group and m.user_id = v_uid),
    (select nullif(btrim(p.full_name), '') from public.profiles p where p.id = v_uid),
    (select p.username from public.profiles p where p.id = v_uid),
    '—') into v_name;

  insert into public.group_chat_messages (group_id, sender_id, sender_name, body, images)
  values (p_group, v_uid, left(v_name, 60), v_body, v_images)
  returning * into v_msg;

  insert into public.group_chat_reads (group_id, user_id, last_read_at)
  values (p_group, v_uid, v_msg.created_at)
  on conflict (group_id, user_id) do update set last_read_at = greatest(group_chat_reads.last_read_at, excluded.last_read_at);

  return jsonb_build_object('message', public.group_chat_message_json(v_msg, v_uid));
end;
$$;

-- Bilder in der Gruppe erlaubt? null liest, true/false setzt (nur Leitung).
-- Ergebnis: { enabled, can_change } oder null ohne Zugang.
create or replace function public.group_chat_image_settings(p_group uuid, p_enabled boolean default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid  uuid := auth.uid();
  v_role text;
  v_on   boolean;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  v_role := public.group_chat_role(p_group, v_uid);
  if v_role is null then return null; end if;
  if p_enabled is not null and v_role = 'leader' then
    update public.training_private_groups set chat_images = p_enabled where id = p_group;
  end if;
  select g.chat_images into v_on from public.training_private_groups g where g.id = p_group;
  return jsonb_build_object('enabled', coalesce(v_on, true), 'can_change', v_role = 'leader');
end;
$$;

revoke all on function public.group_chat_send_images(uuid, text, jsonb) from public, anon;
revoke all on function public.group_chat_image_settings(uuid, boolean) from public, anon;
grant execute on function public.group_chat_send_images(uuid, text, jsonb), public.group_chat_image_settings(uuid, boolean)
  to authenticated;

-- ── Push ────────────────────────────────────────────────────────────────────
-- Wie 20261215140000, neu: Nachricht nur mit Bildern zeigt «📷 Bild» (Sprache der Person).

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
  v_pic   boolean := new.images is not null and length(btrim(new.body)) = 0;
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
        left(new.sender_name || ': ' || case when v_pic then
               case coalesce(r.locale, 'de-CH')
                 when 'fr-CH' then '📷 Photo' when 'it-CH' then '📷 Foto'
                 when 'en' then '📷 Photo' when 'en-GB' then '📷 Photo'
                 else '📷 Bild' end
             else v_text end, 240),
        jsonb_build_object('type', 'group', 'groupId', new.group_id, 'chat', true));
    end loop;
  exception when others then
    null;
  end;
  return new;
end;
$$;
revoke all on function public.group_chat_notify_trigger() from public, anon, authenticated;

commit;
