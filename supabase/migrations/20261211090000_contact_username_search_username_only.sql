-- Benutzernamen-Suche: Fremde sehen nur den Benutzernamen (Entscheid der Nutzerin 2026-12-04,
-- Datenschutz/DSA: keine offene Community, keine öffentlichen Profile).
--
-- Ersetzt nur den Funktionskörper von contact_username_search aus 20261209130000:
--   * gleiche Signatur und Rückgabe (username, display_name), damit ausgelieferte Apps
--     ohne Update weiterlaufen;
--   * display_name ist ab jetzt immer null – der Profilname (full_name) verlässt den
--     Server bei der Suche nicht mehr;
--   * alles andere unverändert: nur Konten mit contact_requests_by_username, nie das
--     eigene Konto, keine Blockierung in einer der beiden Richtungen, höchstens 10
--     Treffer, 30 Suchen pro Minute / 300 pro Tag.
-- Rein additiv/ersetzend, keine Tabelle und keine Daten werden geändert.

begin;


create or replace function public.contact_username_search(p_query text)
returns table (username text, display_name text)
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_query text := lower(ltrim(trim(coalesce(p_query, '')), '@'));
  v_now timestamptz := clock_timestamp();
  v_quota public.contact_search_quota%rowtype;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  -- Zu kurze oder zu lange Eingaben: keine Suche, kein Zählerschritt.
  if char_length(v_query) < 3 or char_length(v_query) > 30 then
    return;
  end if;

  insert into public.contact_search_quota as q (user_id, minute_start, minute_count, day_start, day_count)
  values (v_uid, v_now, 0, v_now, 0)
  on conflict (user_id) do nothing;

  select * into v_quota from public.contact_search_quota q where q.user_id = v_uid for update;

  if v_quota.minute_start <= v_now - interval '1 minute' then
    v_quota.minute_start := v_now;
    v_quota.minute_count := 0;
  end if;
  if v_quota.day_start <= v_now - interval '24 hours' then
    v_quota.day_start := v_now;
    v_quota.day_count := 0;
  end if;

  if v_quota.minute_count >= 30 or v_quota.day_count >= 300 then
    raise exception 'contact_search_rate_limited' using errcode = 'P0001';
  end if;

  update public.contact_search_quota q
  set minute_start = v_quota.minute_start, minute_count = v_quota.minute_count + 1,
      day_start = v_quota.day_start, day_count = v_quota.day_count + 1
  where q.user_id = v_uid;

  -- Präfixvergleich mit left() statt LIKE: «_» und «%» im Benutzernamen sind
  -- dadurch keine Platzhalter.
  return query
  select p.username, null::text
  from public.profiles p
  where p.username is not null
    and p.contact_requests_by_username
    and p.id <> v_uid
    and left(lower(p.username), char_length(v_query)) = v_query
    and not exists (
      select 1 from public.contact_blocks b
      where (b.blocker_id = v_uid and b.blocked_id = p.id)
         or (b.blocker_id = p.id and b.blocked_id = v_uid)
    )
  order by (lower(p.username) = v_query) desc, char_length(p.username), lower(p.username)
  limit 10;
end;
$$;

revoke all on function public.contact_username_search(text) from public, anon;
grant execute on function public.contact_username_search(text) to authenticated;

commit;
