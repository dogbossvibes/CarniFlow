-- Profilbild in Anyvis (06.12.2026, Mockup community/mockup-profilbild.png).
--
-- Rein additiv: neuer privater Bucket, neue Tabelle, neue Funktionen und
-- Storage-Policies nur für diesen Bucket. Keine bestehende Tabelle, Zeile oder
-- Policy wird gelöscht oder umgeschrieben. Einzige Änderung an Bestehendem:
-- community_reports bekommt die zusätzliche Quelle 'profile_photo' (die
-- Prüfregel wird nur erweitert, vorhandene Werte bleiben erlaubt).
--
-- Sichtbarkeit (Entscheid 04.12.: keine öffentlichen Profile):
--   * die Person selbst,
--   * bestätigte Verbindung (Kontakt oder Trainer:in/Kund:in, beide Richtungen),
--   * gemeinsame aktive Trainingsgruppe (community_share_group),
--   * nie bei Blockierung, in keine Richtung.
-- Die Benutzernamen-Suche liefert kein Bild (sie nutzt diese Funktionen nicht).
--
-- Speicher: Bucket 'profile-photos' ist privat. Pfad '<user_id>/<zeitstempel>.jpg'.
-- Andere lesen nur das aktuelle Bild und nur über kurzlebige signierte Links.
-- Löschen darf nur die Person selbst; ein Bild mit offener Meldung bleibt bis
-- zum Abschluss der Prüfung erhalten (Beleg nach DSA).

begin;

-- ── 1. Bucket (privat, nur JPEG, höchstens 2 MB) ────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-photos', 'profile-photos', false, 2097152, array['image/jpeg'])
on conflict (id) do nothing;

-- ── 2. Aktuelles Bild pro Person ────────────────────────────────────────────
create table if not exists public.profile_photos (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  path       text not null,
  updated_at timestamptz not null default now(),
  constraint profile_photos_path_shape check (
    path ~ '^[0-9a-f-]{36}/[0-9]{10,16}\.jpg$'
    and split_part(path, '/', 1) = user_id::text)
);

alter table public.profile_photos enable row level security;
revoke all on public.profile_photos from anon, authenticated;
grant select on public.profile_photos to authenticated;

drop policy if exists profile_photos_select_own on public.profile_photos;
create policy profile_photos_select_own on public.profile_photos
  for select to authenticated using (user_id = auth.uid());
-- Schreiben nur über profile_photo_set() / profile_photo_clear().

-- ── 3. Darf p_viewer das Bild von p_owner sehen? ────────────────────────────
create or replace function public.profile_photo_can_view(p_viewer uuid, p_owner uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select p_viewer is not null and p_owner is not null and (
    p_viewer = p_owner
    or (
      not exists (
        select 1 from public.contact_blocks b
        where (b.blocker_id = p_viewer and b.blocked_id = p_owner)
           or (b.blocker_id = p_owner and b.blocked_id = p_viewer))
      and (
        exists (
          select 1 from public.connections c
          where c.status = 'accepted'
            and ((c.owner_user_id = p_viewer and c.connected_user_id = p_owner)
              or (c.owner_user_id = p_owner and c.connected_user_id = p_viewer)))
        or public.community_share_group(p_viewer, p_owner)
      )
    )
  );
$$;
revoke all on function public.profile_photo_can_view(uuid, uuid) from public, anon, authenticated;

-- Storage-Hilfen (security definer, weil community_reports und profile_photos
-- für andere nicht lesbar sind).
create or replace function public.profile_photo_object_readable(p_name text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select auth.uid() is not null and (
    split_part(p_name, '/', 1) = auth.uid()::text
    or exists (
      select 1 from public.profile_photos p
      where p.path = p_name and public.profile_photo_can_view(auth.uid(), p.user_id))
  );
$$;

create or replace function public.profile_photo_object_locked(p_name text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.community_reports r
    where r.source = 'profile_photo'
      and (r.status in ('open', 'in_review') or r.keep)
      and r.context @> jsonb_build_array(jsonb_build_object('path', p_name)));
$$;
revoke all on function public.profile_photo_object_readable(text) from public, anon;
revoke all on function public.profile_photo_object_locked(text) from public, anon;
grant execute on function public.profile_photo_object_readable(text) to authenticated;
grant execute on function public.profile_photo_object_locked(text) to authenticated;

-- ── 4. Storage-Policies (nur Bucket 'profile-photos') ──────────────────────
drop policy if exists profile_photos_read on storage.objects;
create policy profile_photos_read on storage.objects for select to authenticated
using (bucket_id = 'profile-photos' and public.profile_photo_object_readable(name));

drop policy if exists profile_photos_insert on storage.objects;
create policy profile_photos_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'profile-photos'
  and (storage.foldername(name))[1] = auth.uid()::text
  and name ~ '^[0-9a-f-]{36}/[0-9]{10,16}\.jpg$'
);

drop policy if exists profile_photos_delete on storage.objects;
create policy profile_photos_delete on storage.objects for delete to authenticated
using (
  bucket_id = 'profile-photos'
  and (storage.foldername(name))[1] = auth.uid()::text
  and not public.profile_photo_object_locked(name)
);
-- Kein Update: jedes neue Bild bekommt einen neuen Pfad.

-- ── 5. Eigenes Bild setzen / entfernen ──────────────────────────────────────
-- Gibt den bisherigen Pfad zurück (oder NULL), damit die App die alte Datei
-- löschen kann. Die Datei muss bereits hochgeladen sein.
create or replace function public.profile_photo_set(p_path text)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_old text;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_path is null
     or p_path !~ '^[0-9a-f-]{36}/[0-9]{10,16}\.jpg$'
     or split_part(p_path, '/', 1) <> v_uid::text then
    raise exception 'invalid path' using errcode = '22023';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'profile-photos' and o.name = p_path) then
    raise exception 'file missing' using errcode = 'P0002';
  end if;

  select p.path into v_old from public.profile_photos p where p.user_id = v_uid;
  insert into public.profile_photos (user_id, path, updated_at)
  values (v_uid, p_path, now())
  on conflict (user_id) do update set path = excluded.path, updated_at = excluded.updated_at;
  return nullif(v_old, p_path);
end;
$$;

create or replace function public.profile_photo_clear()
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_old text;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  delete from public.profile_photos p where p.user_id = v_uid returning p.path into v_old;
  return v_old;
end;
$$;

-- ── 6. Bilder anderer lesen (nur sichtbare, höchstens 200 auf einmal) ───────
create or replace function public.profile_photo_paths(p_users uuid[])
returns table (user_id uuid, path text, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_users is null or coalesce(array_length(p_users, 1), 0) = 0 then
    return;
  end if;
  if array_length(p_users, 1) > 200 then
    raise exception 'too many users' using errcode = '22023';
  end if;
  return query
    select p.user_id, p.path, p.updated_at
    from public.profile_photos p
    where p.user_id = any (p_users)
      and public.profile_photo_can_view(v_uid, p.user_id);
end;
$$;

-- ── 7. Profilbild melden ────────────────────────────────────────────────────
-- Quelle 'profile_photo' zur Prüfregel hinzufügen (bestehende Werte bleiben).
do $c$
declare r record; v_sources text[];
begin
  select array_agg(distinct k) into v_sources from (
    select unnest(array['chat_message','contact','profile','group_message',
                        'share','board_post','public_post','public_answer','profile_photo']) k
    union select distinct source from public.community_reports
  ) x;
  for r in select c.conname from pg_constraint c
            where c.conrelid = 'public.community_reports'::regclass and c.contype = 'c'
              and pg_get_constraintdef(c.oid) ilike '%source%'
              and pg_get_constraintdef(c.oid) not ilike '%reason%'
              and pg_get_constraintdef(c.oid) not ilike '%length(note)%' loop
    execute format('alter table public.community_reports drop constraint %I', r.conname);
  end loop;
  execute format('alter table public.community_reports add constraint community_reports_source_check check (source = any (%L::text[]))', v_sources);
end $c$;

-- Ergebnis wie community_report_submit: 'ok', 'invalid', 'not_allowed', 'rate_limited'.
-- Grund ist immer 'inappropriate'; der Pfad des Bildes wird als Beleg festgehalten.
create or replace function public.profile_photo_report(
  p_user       uuid,
  p_note       text default null,
  p_also_block boolean default false
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid   uuid := auth.uid();
  v_photo public.profile_photos%rowtype;
  v_note  text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_user is null or p_user = v_uid or coalesce(length(v_note), 0) > 1000 then
    return 'invalid';
  end if;
  if (select count(*) from public.community_reports r
      where r.reporter_id = v_uid and r.created_at > now() - interval '1 day') >= 10 then
    return 'rate_limited';
  end if;
  if not public.profile_photo_can_view(v_uid, p_user) then
    return 'not_allowed';
  end if;
  select * into v_photo from public.profile_photos p where p.user_id = p_user;
  if v_photo.user_id is null then
    return 'invalid';
  end if;

  insert into public.community_reports
    (reporter_id, reported_user_id, source, reason, note, context, also_blocked)
  values
    (v_uid, p_user, 'profile_photo', 'inappropriate', v_note,
     jsonb_build_array(jsonb_build_object('path', v_photo.path, 'updated_at', v_photo.updated_at)),
     coalesce(p_also_block, false));

  if coalesce(p_also_block, false) then
    perform public.contact_block(p_user);
  end if;
  return 'ok';
end;
$$;

revoke all on function public.profile_photo_set(text) from public, anon;
revoke all on function public.profile_photo_clear() from public, anon;
revoke all on function public.profile_photo_paths(uuid[]) from public, anon;
revoke all on function public.profile_photo_report(uuid, text, boolean) from public, anon;
grant execute on function public.profile_photo_set(text) to authenticated;
grant execute on function public.profile_photo_clear() to authenticated;
grant execute on function public.profile_photo_paths(uuid[]) to authenticated;
grant execute on function public.profile_photo_report(uuid, text, boolean) to authenticated;

commit;
