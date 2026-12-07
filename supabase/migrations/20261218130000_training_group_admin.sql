-- Gruppen-Grundfunktionen (Lückenliste 2026-12-07): Gruppe umbenennen, Leitung übergeben,
-- und beim Löschen eines Kontos die Gruppe an ein Mitglied übergeben statt sie für alle
-- Mitglieder mitzulöschen (training_private_groups.owner_id … on delete cascade).
--
-- Additiv: neue Funktionen, keine bestehende Funktion wird ersetzt. Daten ändern sich nur durch
-- ausdrückliche Aufrufe (umbenennen, übergeben) bzw. beim Konto-Löschen (Besitz wechselt).
-- Zusätzlich: group_distraction_tasks.group_id bekommt «on delete cascade» wie alle anderen
-- Gruppentabellen. Ohne das konnte das Löschen einer Gruppe (und damit eines Kontos, das eine
-- Gruppe ohne weitere Mitglieder besitzt) am Fremdschlüssel scheitern. Die Zeilen sind kurzlebige
-- Ablenkungsaufgaben mit Ablaufzeit (purge_at) innerhalb genau dieser Gruppe.

create or replace function public.training_group_admin_v1(p_action text, p_request jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
 set lock_timeout to '3s'
as $function$
declare u uuid:=auth.uid();g uuid;target uuid;ep uuid;t text;gv public.training_private_groups;
begin
 case p_action
 when 'rename' then
  -- Besitzer:in oder Organisator:in einer laufenden Gruppe.
  perform public.training_private_request(p_request,array['groupId','title']);
  g:=public.training_private_uuid(p_request,'groupId'); t:=public.training_private_text(p_request,'title',80);
  perform public.training_private_lock_group(g); select * into gv from public.training_private_groups where id=g;
  if not found or gv.ended_at is not null or not public.training_private_manager(g,u) then
   raise exception using errcode='42501',message='GROUP_UNAVAILABLE'; end if;
  update public.training_private_groups set title=t where id=g;
  perform public.training_private_invalidate(g,null,null);
 when 'transfer' then
  -- Nur die Besitzer:in; Ziel ist ein aktives Mitglied. Die bisherige Besitzer:in bleibt als
  -- Organisator:in in der Gruppe und kann weiter planen.
  perform public.training_private_request(p_request,array['groupId','memberUserId','membershipId']);
  g:=public.training_private_uuid(p_request,'groupId'); target:=public.training_private_uuid(p_request,'memberUserId');
  ep:=public.training_private_uuid(p_request,'membershipId');
  perform public.training_private_lock_group(g); select * into gv from public.training_private_groups where id=g;
  if not found or gv.owner_id is distinct from u or gv.ended_at is not null then
   raise exception using errcode='42501',message='GROUP_UNAVAILABLE'; end if;
  if target=u then raise exception using errcode='P0001',message='GROUP_CONFLICT'; end if;
  if not exists(select 1 from public.training_private_members where group_id=g and user_id=target and epoch=ep and left_at is null) then
   raise exception using errcode='42501',message='GROUP_UNAVAILABLE'; end if;
  if (select count(*) from public.training_private_groups where owner_id=target)>=100 then
   raise exception using errcode='P0001',message='GROUP_LIMIT'; end if;
  update public.training_private_groups set owner_id=target where id=g;
  update public.training_private_members set role='member' where group_id=g and user_id=target;
  update public.training_private_members set role='organizer' where group_id=g and user_id=u and left_at is null;
  perform public.training_private_invalidate(g,null,null);
 else raise exception using errcode='22023',message='GROUP_INVALID_REQUEST';
 end case;
 return jsonb_build_object('version',1,'serverNowMs',public.training_private_ms(clock_timestamp()),
  'group',public.training_private_group_json(g));
end $function$;

revoke all on function public.training_group_admin_v1(text, jsonb) from public, anon, authenticated;
grant execute on function public.training_group_admin_v1(text, jsonb) to authenticated, service_role;

-- Vor dem Löschen eines Kontos (Edge Function delete-account, nur service_role): jede Gruppe der
-- Person geht an das am längsten aktive Mitglied, Organisator:innen zuerst. Gruppen ohne weitere
-- aktive Mitglieder bleiben unverändert und fallen mit dem Konto weg (niemand sonst hat dort Daten).
-- Gibt die Zahl der übergebenen Gruppen zurück.
create or replace function public.training_private_handover_owned_groups(p_user uuid)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
 set lock_timeout to '3s'
as $function$
declare g uuid; heir uuid; n integer:=0;
begin
 if p_user is null then raise exception using errcode='22023',message='GROUP_INVALID_REQUEST'; end if;
 for g in select id from public.training_private_groups where owner_id=p_user order by id loop
  perform public.training_private_lock_group(g);
  select m.user_id into heir from public.training_private_members m
   where m.group_id=g and m.user_id<>p_user and m.left_at is null
   order by (m.role='organizer') desc, m.joined_at, m.user_id limit 1;
  if heir is not null then
   update public.training_private_groups set owner_id=heir where id=g;
   update public.training_private_members set role='member' where group_id=g and user_id=heir;
   perform public.training_private_invalidate(g,null,null);
   n:=n+1;
  end if;
 end loop;
 return n;
end $function$;

revoke all on function public.training_private_handover_owned_groups(uuid) from public, anon, authenticated;
grant execute on function public.training_private_handover_owned_groups(uuid) to service_role;

do $$ begin
 if exists (select 1 from pg_constraint where conname='group_distraction_tasks_group_id_fkey' and confdeltype<>'c') then
  alter table public.group_distraction_tasks drop constraint group_distraction_tasks_group_id_fkey;
  alter table public.group_distraction_tasks add constraint group_distraction_tasks_group_id_fkey
   foreign key (group_id) references public.training_private_groups(id) on delete cascade;
 end if;
end $$;
