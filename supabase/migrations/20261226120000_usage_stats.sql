-- ANYVO Nutzungsmessung (12.12.2026), anonym und in der EU (Supabase Irland).
--
-- Stufe 1: usage_stats() zählt den Einstieg (Konto → Hund → Training → Abo) und die
--          Retention aus Daten, die schon in der Datenbank liegen. Es wird dafür nichts
--          Neues gespeichert. Die Funktion gibt nur Summen und Prozente zurück, nie
--          Personen; Gruppen unter 5 Konten werden ausgeblendet (null).
-- Stufe 2: usage_events nimmt wenige anonyme App-Ereignisse auf, nur wenn die Person in
--          der App «Nutzungsstatistik teilen» eingeschaltet hat. Die Tabelle hat keine
--          Spalte für Konto, Gerät, Uhrzeit, Inhalte oder Standort; gespeichert wird nur
--          der Tag. Ereignisnamen sind fest, Zusatzangaben nur kurze Kennwörter.
--
-- Zugriff: Schreiben nur über log_usage_events(). Die App ruft sie bewusst ohne
-- Anmeldung auf (nur mit dem öffentlichen App-Schlüssel), damit ein Ereignis auch in
-- den Server-Protokollen nie mit einem Konto verknüpft ist. Lesen nur über
-- usage_stats() für Konten in app_admins (Eintrag nur per SQL/service_role).
-- Rein additiv: neue Tabellen und Funktionen, keine Änderung bestehender Tabellen oder
-- Daten. Rohereignisse werden nach 13 Monaten gelöscht (täglicher Job, nur mit pg_cron).

begin;

-- ── ANYVO-Team (nur per SQL gepflegt) ───────────────────────────────────────

create table if not exists public.app_admins (
  user_id   uuid primary key references auth.users(id) on delete cascade,
  added_at  timestamptz not null default now()
);
alter table public.app_admins enable row level security;
revoke all on public.app_admins from anon, authenticated;
grant all on public.app_admins to service_role;

create or replace function public.usage_stats_access()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.app_admins a where a.user_id = auth.uid());
$$;

-- ── Stufe 2: anonyme Ereignisse ─────────────────────────────────────────────

create table if not exists public.usage_events (
  id          bigint generated always as identity primary key,
  event       text not null,
  detail      text,
  platform    text not null,
  app_version text,
  locale      text,
  day         date not null default current_date,
  constraint usage_events_event_chk check (event in (
    'app_opened', 'onboarding_step', 'onboarding_done', 'area_opened',
    'paywall_viewed', 'purchase_cancelled', 'feature_used')),
  constraint usage_events_detail_chk check (detail is null or detail ~ '^[a-z0-9_]{1,32}$'),
  constraint usage_events_platform_chk check (platform in ('ios', 'android', 'web')),
  constraint usage_events_version_chk check (app_version is null or app_version ~ '^[0-9]{1,3}(\.[0-9]{1,3}){0,3}$'),
  constraint usage_events_locale_chk check (locale is null or locale in ('de', 'gsw', 'en', 'fr', 'it'))
);

create index if not exists usage_events_day_event_idx on public.usage_events (day, event);

alter table public.usage_events enable row level security;
revoke all on public.usage_events from anon, authenticated;
grant all on public.usage_events to service_role;

-- Nimmt höchstens 50 Ereignisse je Aufruf an. Ungültige Einträge werden still
-- übersprungen (die App soll nie an der Statistik scheitern). Der Tag darf bis
-- 7 Tage zurückliegen (offline gesammelt), sonst gilt heute. Schutz vor Missbrauch:
-- höchstens 200'000 Ereignisse pro Tag insgesamt, danach wird nichts mehr angenommen.
create or replace function public.log_usage_events(p_events jsonb)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item jsonb;
  v_day  date;
  v_n    integer := 0;
begin
  if p_events is null or jsonb_typeof(p_events) <> 'array' then
    return 0;
  end if;
  if (select count(*) from public.usage_events where day = current_date) >= 200000 then
    return 0;
  end if;
  for v_item in select value from jsonb_array_elements(p_events) with ordinality as e(value, n) where n <= 50
  loop
    if jsonb_typeof(v_item) <> 'object' then continue; end if;
    begin
      v_day := nullif(v_item->>'day', '')::date;
    exception when others then
      v_day := null;
    end;
    if v_day is null or v_day > current_date or v_day < current_date - 7 then
      v_day := current_date;
    end if;
    begin
      insert into public.usage_events (event, detail, platform, app_version, locale, day)
      values (v_item->>'event', nullif(v_item->>'detail', ''), v_item->>'platform',
              nullif(v_item->>'app_version', ''), nullif(v_item->>'locale', ''), v_day);
      v_n := v_n + 1;
    exception when check_violation or not_null_violation then
      null; -- ungültig: überspringen
    end;
  end loop;
  return v_n;
end;
$$;

create or replace function public.usage_events_purge()
returns integer
language sql
security definer
set search_path = public, pg_temp
as $$
  with d as (delete from public.usage_events where day < current_date - interval '13 months' returning 1)
  select count(*)::integer from d;
$$;

-- ── Stufe 1 + Auswertung ────────────────────────────────────────────────────
--
-- Aktiv = in dieser Woche ein Training, eine Trainingseinheit, eine Fährte zu einer
-- Einheit oder einen Gesundheitseintrag angelegt. Interne Testkonten und das
-- ANYVO-Team zählen nicht mit.

create or replace function public.usage_stats(p_weeks integer default 12)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_weeks   integer := least(greatest(coalesce(p_weeks, 12), 1), 104);
  v_since   date;
  v_min     constant integer := 5;   -- kleinere Gruppen werden nicht gezeigt
  v_result  jsonb;
begin
  if not public.usage_stats_access() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  v_since := current_date - (v_weeks * 7);

  with
  konten as (
    select u.id, u.created_at
    from auth.users u
    left join public.profiles p on p.id = u.id
    where coalesce(p.is_internal_tester, false) = false
      and not exists (select 1 from public.app_admins a where a.user_id = u.id)
  ),
  aktivitaet as (
    select owner_id as user_id, created_at from public.training_sessions
    union all select owner_id, created_at from public.training_units
    union all select owner_id, created_at from public.training_unit_tracks
    union all select owner_id, created_at from public.dog_health_entries
  ),
  erster_hund as (
    select owner_id as user_id, min(created_at) as at from public.dogs where owner_id is not null group by owner_id
  ),
  erstes_training as (
    select user_id, min(created_at) as at from aktivitaet group by user_id
  ),
  abo as (
    select user_id from public.subscriptions
    where status in ('active', 'trialing') and plan in ('active', 'founder_active', 'trainer')
  ),
  neu as (
    select k.id, k.created_at,
           h.at as hund_at, t.at as training_at,
           (k.id in (select user_id from abo)) as mit_abo
    from konten k
    left join erster_hund h on h.user_id = k.id
    left join erstes_training t on t.user_id = k.id
    where k.created_at >= v_since
  ),
  -- Für «nach 7 Tagen» nur Konten, die schon 7 Tage alt sind.
  neu7 as (select * from neu where created_at <= now() - interval '7 days'),
  kohorten as (
    select date_trunc('week', created_at)::date as woche, id from konten where created_at >= v_since
  ),
  kohorten_aktiv as (
    select k.woche, k.id,
      bool_or(a.created_at >= k.woche + 7  and a.created_at < k.woche + 14) as w1,
      bool_or(a.created_at >= k.woche + 28 and a.created_at < k.woche + 35) as w4,
      bool_or(a.created_at >= k.woche + 84 and a.created_at < k.woche + 91) as w12
    from kohorten k
    left join aktivitaet a on a.user_id = k.id
    group by k.woche, k.id
  ),
  ereignisse as (
    select event, detail, count(*) as n from public.usage_events
    where day >= v_since group by event, detail
  )
  select jsonb_build_object(
    'weeks', v_weeks,
    'since', v_since,
    'min_group', v_min,
    'new_accounts', (select count(*) from neu),
    'active_last_week', (
      select count(distinct a.user_id) from aktivitaet a
      join konten k on k.id = a.user_id
      where a.created_at >= now() - interval '7 days'),
    'accounts_total', (select count(*) from konten),
    'with_subscription', (select count(*) from konten k where k.id in (select user_id from abo)),
    'funnel', case when (select count(*) from neu7) < v_min then null else jsonb_build_object(
      'base', (select count(*) from neu7),
      'dog_1d', (select round(100.0 * count(*) filter (where hund_at <= created_at + interval '1 day') / count(*)) from neu7),
      'dog_7d', (select round(100.0 * count(*) filter (where hund_at <= created_at + interval '7 days') / count(*)) from neu7),
      'training_7d', (select round(100.0 * count(*) filter (where training_at <= created_at + interval '7 days') / count(*)) from neu7),
      'subscription', (select round(100.0 * count(*) filter (where mit_abo) / count(*)) from neu7),
      'median_days_to_training', (
        select round((percentile_cont(0.5) within group (order by extract(epoch from (training_at - created_at)) / 86400))::numeric, 1)
        from neu7 where training_at is not null and training_at >= created_at)
    ) end,
    'cohorts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'week', woche,
        'size', n,
        'w1',  case when n < v_min or woche + 14 > current_date then null else round(100.0 * w1 / n) end,
        'w4',  case when n < v_min or woche + 35 > current_date then null else round(100.0 * w4 / n) end,
        'w12', case when n < v_min or woche + 91 > current_date then null else round(100.0 * w12 / n) end
      ) order by woche)
      from (
        select woche, count(*) as n,
               count(*) filter (where w1) as w1, count(*) filter (where w4) as w4, count(*) filter (where w12) as w12
        from kohorten_aktiv group by woche
      ) c
    ), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('event', event, 'detail', detail, 'count', n) order by event, n desc)
      from ereignisse where n >= v_min
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.usage_stats_access() from public, anon;
revoke all on function public.log_usage_events(jsonb) from public;
revoke all on function public.usage_stats(integer) from public, anon;
revoke all on function public.usage_events_purge() from public, anon, authenticated;
grant execute on function public.usage_stats_access() to authenticated;
grant execute on function public.log_usage_events(jsonb) to anon, authenticated;
grant execute on function public.usage_stats(integer) to authenticated;
grant execute on function public.usage_events_purge() to service_role;

-- ── Job (nur mit pg_cron; bestehende Jobs bleiben unverändert) ──────────────

do $cron$
begin
  if to_regclass('cron.job') is null then
    raise notice 'pg_cron fehlt: Löschung alter Nutzungsereignisse nicht angelegt';
    return;
  end if;
  if not exists (select 1 from cron.job where jobname = 'anyvo-usage-events-purge-v1') then
    perform cron.schedule('anyvo-usage-events-purge-v1', '23 3 * * *',
      $job$set statement_timeout='60s'; select public.usage_events_purge();$job$);
  end if;
end
$cron$;

commit;
