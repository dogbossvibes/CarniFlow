-- LOCAL ONLY: local Docker/Unix socket. All fixtures roll back.
-- Verifies 20261218130000_training_group_admin.sql on top of baseline and the training-group chain
-- (server baseline, stage1, member cap): Gruppe umbenennen, Leitung übergeben, Übergabe beim
-- Konto-Löschen statt Mitlöschen der Gruppe, Fremdschlüssel group_distraction_tasks.
\set ON_ERROR_STOP on
begin;
do $$ begin if inet_server_addr() is not null then raise exception 'Local Unix socket required'; end if; end $$;
create temporary table qa_assertions(label text);
grant all on qa_assertions to authenticated, anon;
create function pg_temp.ok(label text, condition boolean) returns void language plpgsql as $$
begin
 if condition is distinct from true then raise exception 'ADMIN FAIL: %',label; end if;
 insert into qa_assertions values(label);
end $$;
create function pg_temp.fails(label text, expected text, command text) returns void language plpgsql as $$
declare got text := null;
begin
 begin execute command; exception when others then got := sqlerrm; end;
 if got is distinct from expected then raise exception 'ADMIN FAIL: % (expected %, got %)', label, expected, coalesce(got,'success'); end if;
 insert into qa_assertions values(label);
end $$;
create function pg_temp.as_user(p uuid) returns void language sql as $$
 select set_config('request.jwt.claim.sub', p::text, true), set_config('request.jwt.claims', json_build_object('sub',p,'role','authenticated')::text, true);
$$;
create function pg_temp.g(a text, r jsonb) returns jsonb language sql as $$ select public.training_group_v1(a, r) $$;
create function pg_temp.j(a text, r jsonb) returns jsonb language sql as $$ select public.training_group_join_v1(a, r) $$;
create function pg_temp.a(a text, r jsonb) returns jsonb language sql as $$ select public.training_group_admin_v1(a, r) $$;

-- Gruppen anlegen braucht ein aktives Abo: im Test immer an.
create or replace function public.subscription_verified_initiator_v1() returns boolean language sql stable as $$ select true $$;
grant execute on function public.subscription_verified_initiator_v1() to authenticated;

select pg_temp.ok('App darf umbenennen/übergeben, aber nicht die Übergabe beim Löschen auslösen',
 has_function_privilege('authenticated','public.training_group_admin_v1(text,jsonb)','EXECUTE')
 and not has_function_privilege('anon','public.training_group_admin_v1(text,jsonb)','EXECUTE')
 and not has_function_privilege('authenticated','public.training_private_handover_owned_groups(uuid)','EXECUTE')
 and has_function_privilege('service_role','public.training_private_handover_owned_groups(uuid)','EXECUTE'));
select pg_temp.ok('group_distraction_tasks löscht mit der Gruppe',
 (select confdeltype from pg_constraint where conname='group_distraction_tasks_group_id_fkey') = 'c');

-- Anna (Inhaberin), Bea (später Organisatorin), Carl (Mitglied), Eve (nicht in der Gruppe), Olga (Gruppe allein)
insert into auth.users(id,email) values
 ('a1111111-1111-4111-8111-111111111111','adm-anna@local.test'),('b2222222-2222-4222-8222-222222222222','adm-bea@local.test'),
 ('c3333333-3333-4333-8333-333333333333','adm-carl@local.test'),('e5555555-5555-4555-8555-555555555555','adm-eve@local.test'),
 ('f6666666-6666-4666-8666-666666666666','adm-olga@local.test');

set local role authenticated;
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.g('create','{"groupId":"10000000-0000-4000-8000-000000000001","title":"Vreien","displayName":"Anna"}');
create temporary table qa_code as select pg_temp.j('code_create','{"groupId":"10000000-0000-4000-8000-000000000001"}')->>'code' c;
select pg_temp.as_user('b2222222-2222-4222-8222-222222222222');
select pg_temp.j('request', jsonb_build_object('code',(select c from qa_code),'requestId','20000000-0000-4000-8000-000000000002','displayName','Bea'));
select pg_temp.as_user('c3333333-3333-4333-8333-333333333333');
select pg_temp.j('request', jsonb_build_object('code',(select c from qa_code),'requestId','20000000-0000-4000-8000-000000000003','displayName','Carl'));
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.j('approve','{"groupId":"10000000-0000-4000-8000-000000000001","requestId":"20000000-0000-4000-8000-000000000002"}');
select pg_temp.j('approve','{"groupId":"10000000-0000-4000-8000-000000000001","requestId":"20000000-0000-4000-8000-000000000003"}');
reset role;
create temporary table qa_m as select user_id, epoch from public.training_private_members where group_id='10000000-0000-4000-8000-000000000001';
grant select on qa_m to authenticated;
set local role authenticated;

-- Umbenennen
select pg_temp.as_user('c3333333-3333-4333-8333-333333333333');
select pg_temp.fails('Mitglied ohne Rolle darf nicht umbenennen','GROUP_UNAVAILABLE',
 $q$select pg_temp.a('rename','{"groupId":"10000000-0000-4000-8000-000000000001","title":"Carls Verein"}')$q$);
select pg_temp.as_user('e5555555-5555-4555-8555-555555555555');
select pg_temp.fails('Fremde dürfen nicht umbenennen','GROUP_UNAVAILABLE',
 $q$select pg_temp.a('rename','{"groupId":"10000000-0000-4000-8000-000000000001","title":"Fremd"}')$q$);
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.fails('Leerer Name wird abgelehnt','GROUP_INVALID_REQUEST',
 $q$select pg_temp.a('rename','{"groupId":"10000000-0000-4000-8000-000000000001","title":"   "}')$q$);
select pg_temp.fails('Zusätzliche Felder werden abgelehnt','GROUP_INVALID_REQUEST',
 $q$select pg_temp.a('rename','{"groupId":"10000000-0000-4000-8000-000000000001","title":"X","x":1}')$q$);
select pg_temp.ok('Inhaberin benennt um (Leerzeichen entfernt)',
 pg_temp.a('rename','{"groupId":"10000000-0000-4000-8000-000000000001","title":"  Verein  "}')->'group'->>'title' = 'Verein');
select pg_temp.j('set_role', jsonb_build_object('groupId','10000000-0000-4000-8000-000000000001','memberUserId','b2222222-2222-4222-8222-222222222222',
 'membershipId',(select epoch from qa_m where user_id='b2222222-2222-4222-8222-222222222222'),'role','organizer'));
select pg_temp.as_user('b2222222-2222-4222-8222-222222222222');
select pg_temp.ok('Organisatorin darf umbenennen',
 pg_temp.a('rename','{"groupId":"10000000-0000-4000-8000-000000000001","title":"Verein Ost"}')->'group'->>'title' = 'Verein Ost');

-- Leitung übergeben
select pg_temp.fails('Organisatorin darf die Leitung nicht übergeben','GROUP_UNAVAILABLE',
 format($q$select pg_temp.a('transfer', jsonb_build_object('groupId','10000000-0000-4000-8000-000000000001','memberUserId','c3333333-3333-4333-8333-333333333333','membershipId','%s'))$q$,
  (select epoch from qa_m where user_id='c3333333-3333-4333-8333-333333333333')));
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.fails('Nicht an sich selbst','GROUP_CONFLICT',
 format($q$select pg_temp.a('transfer', jsonb_build_object('groupId','10000000-0000-4000-8000-000000000001','memberUserId','a1111111-1111-4111-8111-111111111111','membershipId','%s'))$q$,
  (select epoch from qa_m where user_id='a1111111-1111-4111-8111-111111111111')));
select pg_temp.fails('Nicht an Fremde','GROUP_UNAVAILABLE',
 $q$select pg_temp.a('transfer','{"groupId":"10000000-0000-4000-8000-000000000001","memberUserId":"e5555555-5555-4555-8555-555555555555","membershipId":"e5555555-5555-4555-8555-555555555555"}')$q$);
select pg_temp.fails('Falsche Mitgliedschaft wird abgelehnt','GROUP_UNAVAILABLE',
 $q$select pg_temp.a('transfer','{"groupId":"10000000-0000-4000-8000-000000000001","memberUserId":"c3333333-3333-4333-8333-333333333333","membershipId":"99999999-9999-4999-8999-999999999999"}')$q$);
select pg_temp.ok('Inhaberin übergibt an Carl',
 pg_temp.a('transfer', jsonb_build_object('groupId','10000000-0000-4000-8000-000000000001','memberUserId','c3333333-3333-4333-8333-333333333333',
  'membershipId',(select epoch from qa_m where user_id='c3333333-3333-4333-8333-333333333333')))->'group'->>'ownerUserId' = 'c3333333-3333-4333-8333-333333333333');
reset role;
select pg_temp.ok('Anna bleibt als Organisatorin, alle drei bleiben Mitglied',
 (select role from public.training_private_members where group_id='10000000-0000-4000-8000-000000000001' and user_id='a1111111-1111-4111-8111-111111111111') = 'organizer'
 and (select count(*) from public.training_private_members where group_id='10000000-0000-4000-8000-000000000001' and left_at is null) = 3);
set local role authenticated;
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.fails('Frühere Inhaberin kann nicht mehr übergeben','GROUP_UNAVAILABLE',
 format($q$select pg_temp.a('transfer', jsonb_build_object('groupId','10000000-0000-4000-8000-000000000001','memberUserId','b2222222-2222-4222-8222-222222222222','membershipId','%s'))$q$,
  (select epoch from qa_m where user_id='b2222222-2222-4222-8222-222222222222')));
select pg_temp.ok('Frühere Inhaberin kann als Organisatorin weiter umbenennen',
 pg_temp.a('rename','{"groupId":"10000000-0000-4000-8000-000000000001","title":"Verein"}')->'group'->>'title' = 'Verein');
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.ok('Frühere Inhaberin kann die Gruppe jetzt verlassen',
 (pg_temp.g('leave', jsonb_build_object('groupId','10000000-0000-4000-8000-000000000001','membershipId',(select epoch from qa_m where user_id='a1111111-1111-4111-8111-111111111111')))->>'left')::boolean);

-- Konto löschen: Carl besitzt die Gruppe; Bea (Organisatorin) übernimmt, die Gruppe bleibt.
select pg_temp.as_user('f6666666-6666-4666-8666-666666666666');
select pg_temp.g('create','{"groupId":"10000000-0000-4000-8000-000000000009","title":"Allein","displayName":"Olga"}');
reset role;
select pg_temp.ok('Übergabe beim Löschen: eine Gruppe übergeben', public.training_private_handover_owned_groups('c3333333-3333-4333-8333-333333333333') = 1);
select pg_temp.ok('Organisatorin wird Inhaberin',
 (select owner_id from public.training_private_groups where id='10000000-0000-4000-8000-000000000001') = 'b2222222-2222-4222-8222-222222222222');
delete from auth.users where id='c3333333-3333-4333-8333-333333333333';
select pg_temp.ok('Gruppe überlebt das Löschen des früheren Inhabers, Bea bleibt Mitglied',
 exists(select 1 from public.training_private_groups where id='10000000-0000-4000-8000-000000000001')
 and exists(select 1 from public.training_private_members where group_id='10000000-0000-4000-8000-000000000001' and user_id='b2222222-2222-4222-8222-222222222222' and left_at is null));
select pg_temp.ok('Gruppe ohne weitere Mitglieder wird nicht übergeben', public.training_private_handover_owned_groups('f6666666-6666-4666-8666-666666666666') = 0);
delete from auth.users where id='f6666666-6666-4666-8666-666666666666';
select pg_temp.ok('Gruppe ohne weitere Mitglieder fällt mit dem Konto weg',
 not exists(select 1 from public.training_private_groups where id='10000000-0000-4000-8000-000000000009'));
select pg_temp.ok('Wer nichts besitzt: nichts übergeben', public.training_private_handover_owned_groups('e5555555-5555-4555-8555-555555555555') = 0);

select count(*) as passed_assertions from qa_assertions;
rollback;
