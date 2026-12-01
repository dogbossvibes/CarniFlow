-- Vereins-Abo (Spec 6): Gruppen-Anzeige. club_plan_v1('group_status') nennt
-- Besitzer:in/Organisator:innen zusätzlich, welche Mitglieder einen Platz haben
-- (seatUserIds), damit die Mitgliederliste «Platz» zeigen kann. Sonst unverändert
-- gegenüber 20261130180000_club_plans.sql. Nur lesend, keine Datenänderung.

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
         'activeUntilMs', public.training_private_ms(cp.active_until),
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
