-- 20261130180000_club_plans.sql
-- Spec 6 Vereins-Abo, PR A: «Verein» (Vereinsrechte für die Übungsleitung) und
-- «Verein Plus» (zusätzlich Active für alle Mitglieder der Vereinsgruppe).
--
-- Rein additiv:
--   * neue Tabelle public.club_plans (für die App gesperrt, nur über RPC),
--   * neue Helfer public.club_rights_active(uuid), public.club_plus_member_active(uuid),
--   * neue RPC public.club_plan_v1(action, request),
--   * public.tracking_private_active_initiator() erkennt zusätzlich Vereinsrechte
--     (Kette gd_active → tracking_private_active_initiator schützt nur Gruppenaktionen),
--   * public.is_pro_member(uuid) erkennt zusätzlich Verein-Plus-Mitglieder (Quotas).
-- Keine bestehenden Daten werden geändert oder gelöscht. Endet ein Vereinsplan, fallen
-- nur Rechte weg; Gruppen, Trainings, Fährten und Pläne bleiben unverändert.
--
-- Platzregel (serverseitig, keine eigene Platz-Tabelle):
--   * Verein:      Besitzer:in + Organisator:innen der Gruppe, Besitzer:in zählt als Platz 1,
--                  danach nach Beitritt (joined_at, user_id), höchstens seat_limit.
--   * Verein Plus: alle aktiven Mitglieder, Besitzer:in zuerst, danach nach Beitritt,
--                  höchstens seat_limit; alle mit Platz haben auch die Vereinsrechte.
-- Ein Konto ohne Platz behält sein eigenes Abo; nichts wird ihm entzogen.
--
-- Freischaltung in Version A nur über club_plan_admin_v1('grant') (service_role, MASTER II mit
-- Freigabe, z. B. Gratis-Aktion). Store-Kauf folgt in PR B.

create table if not exists public.club_plans (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null,
  owner_user_id uuid not null,
  tier text not null,
  seat_limit integer not null,
  source text not null,
  active_until timestamptz not null,
  notes text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  ended_at timestamptz null,
  constraint club_plans_group_id_fkey foreign key (group_id) references public.training_private_groups(id) on delete cascade,
  constraint club_plans_owner_user_id_fkey foreign key (owner_user_id) references auth.users(id) on delete cascade,
  constraint club_plans_tier_check check (tier in ('club', 'club_plus')),
  constraint club_plans_seat_limit_check check (seat_limit between 1 and 500),
  constraint club_plans_source_check check (source in ('store', 'grant')),
  constraint club_plans_notes_check check (notes is null or length(notes) <= 500)
);

create unique index if not exists club_plans_one_open_per_group
  on public.club_plans (group_id) where ended_at is null;
create index if not exists club_plans_open_active
  on public.club_plans (group_id, active_until) where ended_at is null;

alter table public.club_plans enable row level security;
revoke all on table public.club_plans from public, anon, authenticated;
grant all on table public.club_plans to service_role;

drop trigger if exists trg_club_plans_updated_at on public.club_plans;
create trigger trg_club_plans_updated_at
  before update on public.club_plans
  for each row execute function public.set_updated_at();

-- Rang eines Mitglieds innerhalb der Platzregel (1 = Besitzer:in). null = kein Kandidat.
create or replace function public.club_plan_rank(p_plan_id uuid, p_user uuid)
 returns integer
 language sql
 stable security definer
 set search_path to ''
as $function$
 with p as (
  select cp.id, cp.tier, cp.group_id, g.owner_id
  from public.club_plans cp join public.training_private_groups g on g.id = cp.group_id
  where cp.id = p_plan_id and g.ended_at is null
 ), cand as (
  select m.user_id,
   row_number() over (order by (m.user_id = p.owner_id) desc, m.joined_at, m.user_id) as rnk
  from p join public.training_private_members m on m.group_id = p.group_id
  where m.left_at is null
    and (p.tier = 'club_plus' or m.user_id = p.owner_id or m.role = 'organizer')
 )
 select rnk::integer from cand where user_id = p_user
$function$;

create or replace function public.club_plan_used(p_plan_id uuid)
 returns integer
 language sql
 stable security definer
 set search_path to ''
as $function$
 select count(*)::integer
 from public.club_plans cp
 join public.training_private_groups g on g.id = cp.group_id and g.ended_at is null
 join public.training_private_members m on m.group_id = cp.group_id and m.left_at is null
 where cp.id = p_plan_id
   and (cp.tier = 'club_plus' or m.user_id = g.owner_id or m.role = 'organizer')
$function$;

-- Vereinsrechte: Platz in einem laufenden Verein- oder Verein-Plus-Plan.
create or replace function public.club_rights_active(p_user uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
 select p_user is not null and exists (
  select 1 from public.club_plans cp
  where cp.ended_at is null and cp.active_until > clock_timestamp()
    and coalesce(public.club_plan_rank(cp.id, p_user), 2147483647) <= cp.seat_limit
 )
$function$;

-- Active für Mitglieder: nur Verein Plus.
create or replace function public.club_plus_member_active(p_user uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
 select p_user is not null and exists (
  select 1 from public.club_plans cp
  where cp.tier = 'club_plus' and cp.ended_at is null and cp.active_until > clock_timestamp()
    and coalesce(public.club_plan_rank(cp.id, p_user), 2147483647) <= cp.seat_limit
 )
$function$;

revoke all on function public.club_plan_rank(uuid, uuid) from public, anon, authenticated;
revoke all on function public.club_plan_used(uuid) from public, anon, authenticated;
revoke all on function public.club_rights_active(uuid) from public, anon, authenticated;
revoke all on function public.club_plus_member_active(uuid) from public, anon, authenticated;
grant execute on function public.club_plan_rank(uuid, uuid) to service_role;
grant execute on function public.club_plan_used(uuid) to service_role;
grant execute on function public.club_rights_active(uuid) to service_role;
grant execute on function public.club_plus_member_active(uuid) to service_role;

-- Gruppenaktionen (gd_active): bestehende Abo-Prüfung ODER Vereinsrechte.
-- subscription_verified_initiator_v1() ist nur in Production definiert und bleibt unverändert.
-- Wie im Server-Baseline: Body-Prüfung aus, weil die Funktion lokal/Staging fehlen kann.
set check_function_bodies = off;
create or replace function public.tracking_private_active_initiator()
 returns boolean
 language sql
 security definer
 set search_path to ''
as $function$
 select coalesce(public.subscription_verified_initiator_v1(), false)
   or public.club_rights_active(auth.uid())
$function$;
revoke all on function public.tracking_private_active_initiator() from public, anon, authenticated;
grant execute on function public.tracking_private_active_initiator() to service_role;
reset check_function_bodies;

-- Quotas: Premium wie bisher ODER Verein-Plus-Mitglied.
create or replace function public.is_pro_member(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    coalesce((
      select uc.pro_member
      from public.user_capabilities uc
      where uc.user_id = p_user_id
    ), false)
    or exists (
      select 1
      from public.user_entitlements ue
      where ue.user_id = p_user_id
        and ue.entitlement in ('lifetime', 'active_lifetime')
        and ue.revoked_at is null
        and (ue.expires_at is null or ue.expires_at > now())
    )
    or public.club_plus_member_active(p_user_id)
$$;
revoke execute on function public.is_pro_member(uuid) from public, anon, authenticated;
grant execute on function public.is_pro_member(uuid) to service_role;

-- RPC für die App: 'my_status' (nur eigener Stand) und 'group_status' (aktive Mitglieder der
-- Gruppe; Zahlen nur für Besitzer:in/Organisator:innen). Keine Schreibaktion für die App.
create or replace function public.club_plan_v1(p_action text, p_request jsonb)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare
 u uuid := auth.uid();
 g uuid; cp public.club_plans; body jsonb;
begin
 if u is null then raise exception using errcode='42501', message='CLUB_UNAVAILABLE'; end if;
 if p_request is null or jsonb_typeof(p_request) <> 'object' or octet_length(p_request::text) > 4000 then
  raise exception using errcode='22023', message='CLUB_INVALID_REQUEST'; end if;
 case p_action
 when 'my_status' then
  body := jsonb_build_object(
   'clubRights', public.club_rights_active(u),
   'clubPlus', public.club_plus_member_active(u),
   'ownedPlans', coalesce((select jsonb_agg(jsonb_build_object(
      'groupId', p.group_id, 'tier', p.tier, 'seatLimit', p.seat_limit,
      'seatsUsed', public.club_plan_used(p.id), 'activeUntilMs', public.training_private_ms(p.active_until))
      order by p.created_at)
    from public.club_plans p
    where p.owner_user_id = u and p.ended_at is null and p.active_until > clock_timestamp()), '[]'::jsonb));
 when 'group_status' then
  g := public.training_private_uuid(p_request, 'groupId');
  if not public.training_private_member(g, u) then raise exception using errcode='42501', message='CLUB_UNAVAILABLE'; end if;
  select * into cp from public.club_plans
   where group_id = g and ended_at is null and active_until > clock_timestamp();
  if not found then
   body := jsonb_build_object('groupId', g, 'club', null);
  else
   body := jsonb_build_object('groupId', g, 'club', jsonb_build_object(
    'tier', cp.tier,
    'mySeat', coalesce(public.club_plan_rank(cp.id, u), 2147483647) <= cp.seat_limit)
    || case when public.training_private_manager(g, u) then jsonb_build_object(
         'seatLimit', cp.seat_limit, 'seatsUsed', public.club_plan_used(cp.id),
         'activeUntilMs', public.training_private_ms(cp.active_until)) else '{}'::jsonb end);
  end if;
 else
  raise exception using errcode='22023', message='CLUB_INVALID_REQUEST';
 end case;
 return jsonb_build_object('version', 1) || body;
end $function$;

revoke all on function public.club_plan_v1(text, jsonb) from public, anon;
grant execute on function public.club_plan_v1(text, jsonb) to authenticated, service_role;

-- Verwaltung (nur service_role / Admin-SQL, z. B. MASTER II für die Gratis-Aktion):
--   club_plan_admin_v1('grant', {"groupId","tier","seatLimit","activeUntil","notes"?})
--     ersetzt einen offenen Plan der Gruppe (alter wird beendet, nicht gelöscht);
--   club_plan_admin_v1('end', {"groupId"}) beendet den offenen Plan.
create or replace function public.club_plan_admin_v1(p_action text, p_request jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
 g uuid; cp public.club_plans; tier_v text; seats integer; until_v timestamptz; body jsonb;
begin
 if p_request is null or jsonb_typeof(p_request) <> 'object' then
  raise exception using errcode='22023', message='CLUB_INVALID_REQUEST'; end if;
 g := (p_request->>'groupId')::uuid;
 if g is null then raise exception using errcode='22023', message='CLUB_INVALID_REQUEST'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('club-plan:'||g::text, 0));
 case p_action
 when 'end' then
  update public.club_plans set ended_at = clock_timestamp() where group_id = g and ended_at is null;
  body := jsonb_build_object('groupId', g, 'ended', found);
 when 'grant' then
  tier_v := p_request->>'tier'; seats := (p_request->>'seatLimit')::integer; until_v := (p_request->>'activeUntil')::timestamptz;
  if tier_v is null or tier_v not in ('club', 'club_plus') or seats is null or until_v is null or until_v <= clock_timestamp() then
   raise exception using errcode='22023', message='CLUB_INVALID_REQUEST'; end if;
  if not exists (select 1 from public.training_private_groups where id = g and ended_at is null) then
   raise exception using errcode='22023', message='CLUB_INVALID_REQUEST'; end if;
  update public.club_plans set ended_at = clock_timestamp() where group_id = g and ended_at is null;
  insert into public.club_plans(group_id, owner_user_id, tier, seat_limit, source, active_until, notes)
   select g, gr.owner_id, tier_v, seats, 'grant', until_v, left(p_request->>'notes', 500)
   from public.training_private_groups gr where gr.id = g
   returning * into cp;
  body := jsonb_build_object('groupId', g, 'planId', cp.id, 'tier', cp.tier, 'seatLimit', cp.seat_limit,
   'activeUntilMs', public.training_private_ms(cp.active_until));
 else
  raise exception using errcode='22023', message='CLUB_INVALID_REQUEST';
 end case;
 return jsonb_build_object('version', 1) || body;
end $function$;

revoke all on function public.club_plan_admin_v1(text, jsonb) from public, anon, authenticated;
grant execute on function public.club_plan_admin_v1(text, jsonb) to service_role;
