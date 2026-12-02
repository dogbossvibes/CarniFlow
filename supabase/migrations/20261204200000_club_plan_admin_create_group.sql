-- Vereins-Abo (Spec 6): Freischaltung für Vereinsleitungen ohne ACTIVE.
-- Bisher konnte club_plan_admin_v1('grant') nur eine bestehende Gruppe freischalten,
-- eine Leitung ohne ACTIVE kann aber selbst keine Gruppe erstellen.
-- Neu: Aktion 'create_group' (nur service_role, z. B. MASTER II für die Gratis-Aktion)
-- legt die Gruppe für das Konto der Leitung an (Leitung = Besitzer:in, wie beim
-- normalen Erstellen) und schaltet sie im selben Schritt frei.
-- 'grant' und 'end' bleiben unverändert. Rein additiv, keine bestehenden Daten werden geändert.

create or replace function public.club_plan_admin_v1(p_action text, p_request jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
 g uuid; cp public.club_plans; tier_v text; seats integer; until_v timestamptz; body jsonb;
 owner_v uuid; title_v text; name_v text;
begin
 if p_request is null or jsonb_typeof(p_request) <> 'object' then
  raise exception using errcode='22023', message='CLUB_INVALID_REQUEST'; end if;
 if p_action = 'create_group' then
  owner_v := (p_request->>'ownerUserId')::uuid;
  if owner_v is null and nullif(trim(p_request->>'ownerEmail'), '') is not null then
   select u.id into owner_v from auth.users u where lower(u.email) = lower(trim(p_request->>'ownerEmail'));
  end if;
  title_v := trim(p_request->>'title'); name_v := trim(p_request->>'displayName');
  if owner_v is null or not exists (select 1 from auth.users where id = owner_v)
     or title_v is null or length(title_v) not between 1 and 80
     or name_v is null or length(name_v) not between 1 and 60 then
   raise exception using errcode='22023', message='CLUB_INVALID_REQUEST'; end if;
  g := coalesce((p_request->>'groupId')::uuid, gen_random_uuid());
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('training-group-user:'||owner_v::text, 0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('club-plan:'||g::text, 0));
  if exists (select 1 from public.training_private_groups where id = g)
     or (select count(*) from public.training_private_groups where owner_id = owner_v) >= 100
     or (select count(*) from public.training_private_members m where m.user_id = owner_v and public.training_private_member(m.group_id, owner_v)) >= 100 then
   raise exception using errcode='P0001', message='CLUB_CONFLICT'; end if;
  insert into public.training_private_groups(id, owner_id, title, create_request)
   values (g, owner_v, title_v, jsonb_build_object('source', 'club_grant'));
  insert into public.training_private_members(group_id, user_id, epoch, display_name)
   values (g, owner_v, g, name_v);
  -- Freischaltung wie bei 'grant' (prüft Stufe, Plätze, Datum; Fehler rollt die Gruppe zurück).
  return public.club_plan_admin_v1('grant', jsonb_build_object('groupId', g)
   || (p_request - 'ownerUserId' - 'ownerEmail' - 'title' - 'displayName' - 'groupId'))
   || jsonb_build_object('createdGroup', true);
 end if;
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
