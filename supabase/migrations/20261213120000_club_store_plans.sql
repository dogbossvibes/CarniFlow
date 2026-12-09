-- 20261213120000_club_store_plans.sql
-- Spec 6 Vereins-Abo, Teil B2: Store-Abo der Abo-Gruppe «Verein» an eine Vereinsgruppe binden.
--
-- Rein additiv:
--   * club_plans: neue, leere Spalten für Store-Pläne (bestehende Zeilen bleiben unverändert),
--   * neue Tabelle club_group_reservations (Vereinsname vor dem Kauf, Entscheid E3 A),
--   * neue RPC club_plan_reserve_v1 (App), club_plan_store_apply_v1 (nur service_role),
--   * club_plan_v1 liefert zusätzlich Quelle, Kündigungsvermerk und den letzten abgelaufenen Plan.
-- Nichts wird gelöscht. Endet oder wird ein Store-Abo erstattet, fallen nur Rechte weg
-- (active_until in der Vergangenheit bzw. ended_at gesetzt); Gruppe und alle Daten bleiben.
--
-- Bindung: Ein Store-Abo (store_key = RevenueCat-Projekt/App/Store/Umgebung/Abo-ID) wird beim
-- ersten gültigen Treffer fest an eine Gruppe gebunden. Die Gruppe kommt aus dem RevenueCat-Attribut
-- club_group_id (nur die ID). Gültig nur, wenn die Käufer:in Besitzer:in einer laufenden Gruppe ist
-- oder die ID eine eigene, höchstens 7 Tage alte Reservierung ist (dann wird die Gruppe angelegt).
-- Danach wird das Attribut für dieses Abo nie mehr gelesen.

alter table public.club_plans add column if not exists store_key text null;
alter table public.club_plans add column if not exists store_product_id text null;
alter table public.club_plans add column if not exists store_environment text null;
alter table public.club_plans add column if not exists period_ends_at timestamptz null;
alter table public.club_plans add column if not exists cancel_at_period_end boolean not null default false;
alter table public.club_plans add column if not exists grant_until timestamptz null;

do $$ begin
 if not exists (select 1 from pg_constraint where conname = 'club_plans_store_fields_check') then
  alter table public.club_plans add constraint club_plans_store_fields_check check (
   (source = 'store') = (store_key is not null)
   and (store_key is null or (length(store_key) between 1 and 2000 and store_product_id is not null
        and length(store_product_id) between 1 and 255 and store_environment in ('production', 'sandbox'))));
 end if;
end $$;

create unique index if not exists club_plans_store_key_unique
  on public.club_plans (store_key) where store_key is not null;

create table if not exists public.club_group_reservations (
  id uuid primary key,
  user_id uuid not null,
  title text not null,
  display_name text not null,
  created_at timestamptz not null default now(),
  used_at timestamptz null,
  constraint club_group_reservations_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade,
  constraint club_group_reservations_title_check check (length(title) between 1 and 80),
  constraint club_group_reservations_display_name_check check (length(display_name) between 1 and 60)
);
create index if not exists club_group_reservations_user on public.club_group_reservations (user_id, created_at);
alter table public.club_group_reservations enable row level security;
revoke all on table public.club_group_reservations from public, anon, authenticated;
grant all on table public.club_group_reservations to service_role;

-- App: Vereinsname vor dem Kauf reservieren (Entscheid E3 A). Legt KEINE Gruppe an; die Gruppe
-- entsteht erst, wenn der Server den Kauf bestätigt. Wiederholter Aufruf mit gleichem Namen gibt
-- dieselbe offene Reservierung zurück. Höchstens 5 neue Reservierungen pro Tag.
create or replace function public.club_plan_reserve_v1(p_request jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
 u uuid := auth.uid(); title_v text; name_v text; r public.club_group_reservations;
begin
 if u is null then raise exception using errcode='42501', message='CLUB_UNAVAILABLE'; end if;
 if p_request is null or jsonb_typeof(p_request) <> 'object' or octet_length(p_request::text) > 4000 then
  raise exception using errcode='22023', message='CLUB_INVALID_REQUEST'; end if;
 title_v := trim(p_request->>'title'); name_v := trim(p_request->>'displayName');
 if title_v is null or length(title_v) not between 1 and 80 or name_v is null or length(name_v) not between 1 and 60 then
  raise exception using errcode='22023', message='CLUB_INVALID_REQUEST'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('club-reserve:'||u::text, 0));
 select * into r from public.club_group_reservations
  where user_id = u and used_at is null and title = title_v and created_at > clock_timestamp() - interval '24 hours'
  order by created_at desc limit 1;
 if found then
  update public.club_group_reservations set display_name = name_v where id = r.id returning * into r;
 else
  if (select count(*) from public.club_group_reservations where user_id = u and created_at > clock_timestamp() - interval '24 hours') >= 5 then
   raise exception using errcode='P0001', message='CLUB_CONFLICT'; end if;
  insert into public.club_group_reservations(id, user_id, title, display_name)
   values (gen_random_uuid(), u, title_v, name_v) returning * into r;
 end if;
 return jsonb_build_object('version', 1, 'groupId', r.id);
end $function$;
revoke all on function public.club_plan_reserve_v1(jsonb) from public, anon;
grant execute on function public.club_plan_reserve_v1(jsonb) to authenticated, service_role;

-- Server (Edge Functions subscription-sync / revenuecat-webhook*): frisch gelesene Store-Belege
-- einer Person anwenden. Nur service_role. Ohne Doppelwirkung wiederholbar.
-- p_receipts: [{storeKey, productId, tier, seatLimit, environment, givesAccess, activeUntilMs,
--               periodEndMs, cancelAtPeriodEnd, refundedAtMs}] (Stufe/Plätze aus der Server-Tabelle).
-- Ergebnis je Beleg nur als Status, ohne Personendaten.
create or replace function public.club_plan_store_apply_v1(p_owner uuid, p_attribute text, p_receipts jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
 r jsonb; cp public.club_plans; open_plan public.club_plans; res public.club_group_reservations;
 key_v text; product_v text; tier_v text; seats integer; env_v text; gives boolean; cancel_v boolean;
 until_v timestamptz; period_v timestamptz; refunded_v timestamptz; attr uuid; g uuid; grant_v timestamptz;
 results jsonb := '[]'::jsonb; bound_new boolean := false; pass integer; st text;
begin
 if p_owner is null or not exists (select 1 from auth.users where id = p_owner)
    or p_receipts is null or jsonb_typeof(p_receipts) <> 'array' or jsonb_array_length(p_receipts) > 50 then
  raise exception using errcode='22023', message='CLUB_INVALID_REQUEST'; end if;
 attr := case when lower(p_attribute) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then lower(p_attribute)::uuid end;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('club-store:'||p_owner::text, 0));

 -- Pass 1: bereits gebundene Abos aktualisieren (Verlängerung, Kündigung, Ablauf, Erstattung, Stufe).
 -- Pass 2: neue Abos binden (neueste zuerst, höchstens eines pro Aufruf).
 for pass in 1..2 loop
  for r in select value from jsonb_array_elements(p_receipts) order by (value->>'activeUntilMs')::bigint desc loop
   if jsonb_typeof(r) <> 'object' or jsonb_typeof(r->'storeKey') <> 'string' or jsonb_typeof(r->'productId') <> 'string'
      or jsonb_typeof(r->'givesAccess') <> 'boolean' or jsonb_typeof(r->'cancelAtPeriodEnd') <> 'boolean'
      or jsonb_typeof(r->'activeUntilMs') <> 'number' or jsonb_typeof(r->'periodEndMs') <> 'number'
      or not (r->'refundedAtMs' is null or jsonb_typeof(r->'refundedAtMs') in ('number', 'null')) then
    raise exception using errcode='22023', message='CLUB_INVALID_REQUEST'; end if;
   key_v := r->>'storeKey'; product_v := r->>'productId'; tier_v := r->>'tier'; seats := (r->>'seatLimit')::integer;
   env_v := r->>'environment'; gives := (r->>'givesAccess')::boolean; cancel_v := (r->>'cancelAtPeriodEnd')::boolean;
   until_v := to_timestamp((r->>'activeUntilMs')::bigint / 1000.0);
   period_v := to_timestamp((r->>'periodEndMs')::bigint / 1000.0);
   refunded_v := case when jsonb_typeof(r->'refundedAtMs') = 'number' then to_timestamp((r->>'refundedAtMs')::bigint / 1000.0) end;
   if length(key_v) not between 1 and 2000 or length(product_v) not between 1 and 255
      or tier_v is null or tier_v not in ('club', 'club_plus') or seats is null or seats not between 1 and 500
      or env_v is null or env_v not in ('production', 'sandbox') then
    raise exception using errcode='22023', message='CLUB_INVALID_REQUEST'; end if;
   if refunded_v is not null then until_v := least(until_v, refunded_v); end if;

   select * into cp from public.club_plans where store_key = key_v;
   if pass = 1 then
    if not found then continue; end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('club-plan:'||cp.group_id::text, 0));
    select * into cp from public.club_plans where id = cp.id for update;
    if cp.ended_at is not null then st := 'ended';
    elsif cp.owner_user_id <> p_owner
       or not exists (select 1 from public.training_private_groups where id = cp.group_id and owner_id = p_owner and ended_at is null) then
     -- Konto-Wechsel oder Gruppe beendet: nicht verlängern, läuft von selbst aus. Nichts umhängen.
     st := 'owner_mismatch';
    elsif refunded_v is not null then
     -- Erstattung: Store-Rechte sofort weg. Ein noch laufender Gratiszeitraum bleibt bestehen.
     if cp.grant_until is not null and cp.grant_until > clock_timestamp() then
      update public.club_plans set active_until = cp.grant_until, cancel_at_period_end = true, period_ends_at = period_v
       where id = cp.id;
     else
      update public.club_plans set active_until = least(cp.active_until, greatest(until_v, refunded_v)),
       ended_at = clock_timestamp(), cancel_at_period_end = true, period_ends_at = period_v where id = cp.id;
     end if;
     st := 'refunded';
    else
     update public.club_plans set tier = tier_v, seat_limit = seats, store_product_id = product_v, store_environment = env_v,
      active_until = greatest(until_v, coalesce(cp.grant_until, '-infinity'::timestamptz)),
      period_ends_at = period_v, cancel_at_period_end = cancel_v
      where id = cp.id;
     st := 'updated';
    end if;
   else
    if found then continue; end if;
    if not gives or refunded_v is not null or until_v <= clock_timestamp() then st := 'ignored';
    elsif bound_new or attr is null then st := 'pending_assignment';
    else
     perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('club-plan:'||attr::text, 0));
     g := null; grant_v := null; st := null;
     if exists (select 1 from public.training_private_groups where id = attr) then
      if exists (select 1 from public.training_private_groups where id = attr and owner_id = p_owner and ended_at is null) then
       g := attr;
      end if;
     else
      select * into res from public.club_group_reservations
       where id = attr and user_id = p_owner and used_at is null and created_at > clock_timestamp() - interval '7 days'
       for update;
      if found then
       perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('training-group-user:'||p_owner::text, 0));
       if (select count(*) from public.training_private_groups where owner_id = p_owner) < 100
          and (select count(*) from public.training_private_members m where m.user_id = p_owner and public.training_private_member(m.group_id, p_owner)) < 100 then
        insert into public.training_private_groups(id, owner_id, title, create_request)
         values (attr, p_owner, res.title, jsonb_build_object('source', 'club_store'));
        insert into public.training_private_members(group_id, user_id, epoch, display_name)
         values (attr, p_owner, attr, res.display_name);
        update public.club_group_reservations set used_at = clock_timestamp() where id = attr;
        g := attr;
       end if;
      end if;
     end if;
     if g is not null then
      select * into open_plan from public.club_plans where group_id = g and ended_at is null for update;
      if found and open_plan.source = 'store' and open_plan.active_until > clock_timestamp() then
       g := null; st := 'group_has_store_plan';
      elsif found then
       -- Gratisplan oder abgelaufener Store-Plan: beenden (nicht löschen). Restzeit eines Gratisplans bleibt.
       if open_plan.source = 'grant' and open_plan.active_until > clock_timestamp() then grant_v := open_plan.active_until; end if;
       update public.club_plans set ended_at = clock_timestamp() where id = open_plan.id;
      end if;
     end if;
     if g is null then st := coalesce(st, 'pending_assignment');
     else
      insert into public.club_plans(group_id, owner_user_id, tier, seat_limit, source, active_until, store_key,
        store_product_id, store_environment, period_ends_at, cancel_at_period_end, grant_until, notes)
       values (g, p_owner, tier_v, seats, 'store', greatest(until_v, coalesce(grant_v, '-infinity'::timestamptz)), key_v,
        product_v, env_v, period_v, cancel_v, grant_v, case when env_v = 'sandbox' then 'Sandbox-Testkauf' end);
      bound_new := true; st := 'bound';
     end if;
    end if;
   end if;
   results := results || jsonb_build_array(jsonb_build_object('status', st));
  end loop;
 end loop;
 return jsonb_build_object('version', 1, 'results', results);
end $function$;
revoke all on function public.club_plan_store_apply_v1(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.club_plan_store_apply_v1(uuid, text, jsonb) to service_role;

-- App-Status: zusätzlich Quelle (store/grant), Kündigungsvermerk und Store-Umgebung;
-- group_status nennt Besitzer:in/Organisator:innen den letzten abgelaufenen Plan (Anzeige «Abgelaufen»).
-- Sonst unverändert gegenüber 20261130200000_club_group_status_seats.sql. Nur lesend.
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
      'seatsUsed', public.club_plan_used(p.id), 'activeUntilMs', public.training_private_ms(p.active_until),
      'source', p.source, 'cancelAtPeriodEnd', p.cancel_at_period_end, 'storeProductId', p.store_product_id)
      order by p.created_at)
    from public.club_plans p
    where p.owner_user_id = u and p.ended_at is null and p.active_until > clock_timestamp()), '[]'::jsonb));
 when 'group_status' then
  g := public.training_private_uuid(p_request, 'groupId');
  if not public.training_private_member(g, u) then raise exception using errcode='42501', message='CLUB_UNAVAILABLE'; end if;
  select * into cp from public.club_plans
   where group_id = g and ended_at is null and active_until > clock_timestamp();
  if not found then
   body := jsonb_build_object('groupId', g, 'club', null)
    || case when public.training_private_manager(g, u) then jsonb_build_object('lastPlan', (
         select jsonb_build_object('tier', p.tier, 'source', p.source, 'activeUntilMs', public.training_private_ms(p.active_until))
         from public.club_plans p where p.group_id = g
         order by p.created_at desc, coalesce(p.ended_at, p.active_until) desc limit 1)) else '{}'::jsonb end;
  else
   body := jsonb_build_object('groupId', g, 'club', jsonb_build_object(
    'tier', cp.tier,
    'mySeat', coalesce(public.club_plan_rank(cp.id, u), 2147483647) <= cp.seat_limit)
    || case when public.training_private_manager(g, u) then jsonb_build_object(
         'seatLimit', cp.seat_limit, 'seatsUsed', public.club_plan_used(cp.id),
         'activeUntilMs', public.training_private_ms(cp.active_until),
         'source', cp.source, 'cancelAtPeriodEnd', cp.cancel_at_period_end,
         'seatUserIds', coalesce((select jsonb_agg(m.user_id order by m.joined_at, m.user_id)
           from public.training_private_members m
           where m.group_id = g and m.left_at is null
             and coalesce(public.club_plan_rank(cp.id, m.user_id), 2147483647) <= cp.seat_limit), '[]'::jsonb)) else '{}'::jsonb end);
  end if;
 else
  raise exception using errcode='22023', message='CLUB_INVALID_REQUEST';
 end case;
 return jsonb_build_object('version', 1) || body;
end $function$;

revoke all on function public.club_plan_v1(text, jsonb) from public, anon;
grant execute on function public.club_plan_v1(text, jsonb) to authenticated, service_role;
