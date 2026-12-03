-- Kontakte: Vorschläge beim Tippen eines Benutzernamens.
--
-- Rein additiv. Bestehende Tabellen, Kontakte, Anfragen und Funktionen bleiben
-- unverändert; contact_request_send() sucht weiterhin den exakten Namen.
-- Setzt 20261111220000_contact_requests.sql voraus.
--
-- contact_username_search(p_query) liefert höchstens 10 Profile, deren
-- Benutzername mit der Eingabe beginnt (ohne Gross-/Kleinschreibung, ab
-- 3 Zeichen). Nur Benutzername und Anzeigename, sonst nichts.
-- Gefunden wird nur, wer contact_requests_by_username eingeschaltet hat.
-- Nie gefunden werden: das eigene Konto und Personen, mit denen in einer der
-- beiden Richtungen eine Blockierung besteht.
-- Schutz gegen Massenabfragen: höchstens 30 Suchen pro Minute und 300 pro Tag
-- je Konto; darüber hinaus Fehler 'contact_search_rate_limited'.

begin;

-- Zähler je Konto: eine Zeile pro Person, wird nur überschrieben, nie gelöscht.
create table if not exists public.contact_search_quota (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  minute_start  timestamptz not null default now(),
  minute_count  integer not null default 0,
  day_start     timestamptz not null default now(),
  day_count     integer not null default 0
);

alter table public.contact_search_quota enable row level security;
revoke all on public.contact_search_quota from anon, authenticated;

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
  select p.username, nullif(trim(p.full_name), '')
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
