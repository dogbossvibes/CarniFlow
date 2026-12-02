-- LOCAL ONLY: local Docker/Unix socket. All fixtures roll back.
-- Verifies 20261130180000_club_plans.sql, 20261130190000_club_group_member_cap.sql and
-- 20261130200000_club_group_status_seats.sql and 20261204200000_club_plan_admin_create_group.sql on top of baseline and the training-group chain
-- (stage1 … plan_notify) plus user_entitlements / active_lifetime.
-- Spec 06 Vereins-Abo, PR A: Vereinsrechte (Verein), Active für Mitglieder (Verein Plus).
\set ON_ERROR_STOP on
begin;
do $$ begin if inet_server_addr() is not null then raise exception 'Local Unix socket required'; end if; end $$;
create temporary table qa_assertions(label text);
grant all on qa_assertions to authenticated, anon;
create function pg_temp.ok(label text, condition boolean) returns void language plpgsql as $$
begin
 if condition is distinct from true then raise exception 'CLUB FAIL: %',label; end if;
 insert into qa_assertions values(label);
end $$;
create function pg_temp.fails(label text, expected text, command text) returns void language plpgsql as $$
declare got text := null;
begin
 begin execute command; exception when others then got := sqlerrm; end;
 if got is distinct from expected then raise exception 'CLUB FAIL: % (expected %, got %)', label, expected, coalesce(got,'success'); end if;
 insert into qa_assertions values(label);
end $$;
create function pg_temp.as_user(p uuid) returns void language sql as $$
 select set_config('request.jwt.claim.sub', p::text, true), set_config('request.jwt.claims', json_build_object('sub',p,'role','authenticated')::text, true);
$$;
create function pg_temp.g(a text, r jsonb) returns jsonb language sql as $$ select public.training_group_v1(a, r) $$;
create function pg_temp.j(a text, r jsonb) returns jsonb language sql as $$ select public.training_group_join_v1(a, r) $$;
create function pg_temp.c(a text, r jsonb) returns jsonb language sql as $$ select public.club_plan_v1(a, r) $$;
create function pg_temp.start(sess uuid, dog uuid) returns jsonb language sql as $$
 select public.training_group_session_v1('open', jsonb_build_object('groupId','10000000-0000-4000-8000-000000000001','sessionId',sess,'title','Training','ttlSeconds',3600,'dogId',dog)) $$;

-- Persönliches Abo steuerbar: Standard «kein Active».
create table public.qa_sub_flag(on_ boolean not null);
insert into public.qa_sub_flag values (true);
grant select on public.qa_sub_flag to authenticated;
create or replace function public.subscription_verified_initiator_v1() returns boolean language sql stable as $$ select on_ from public.qa_sub_flag $$;
grant execute on function public.subscription_verified_initiator_v1() to authenticated;

-- Statische Rechte
select pg_temp.ok('RLS an, keine Tabellenrechte für die App',
 (select relrowsecurity from pg_class where relname='club_plans')
 and not has_table_privilege('authenticated','public.club_plans','SELECT')
 and not has_table_privilege('anon','public.club_plans','SELECT'));
select pg_temp.ok('App darf nur die Lese-Schnittstelle aufrufen',
 has_function_privilege('authenticated','public.club_plan_v1(text,jsonb)','EXECUTE')
 and not has_function_privilege('anon','public.club_plan_v1(text,jsonb)','EXECUTE')
 and not has_function_privilege('authenticated','public.club_plan_admin_v1(text,jsonb)','EXECUTE')
 and not has_function_privilege('authenticated','public.club_rights_active(uuid)','EXECUTE')
 and not has_function_privilege('authenticated','public.is_pro_member(uuid)','EXECUTE'));

-- Personen: Anna (Inhaberin), Bea (Organisatorin), Carl, Dora (Mitglieder), Eve (nicht in der Gruppe)
insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,is_sso_user,is_anonymous)
select u,'authenticated','authenticated','club-'||n||'@local.test',now(),'{}','{}',now(),now(),false,false
from (values ('a1111111-1111-4111-8111-111111111111'::uuid,'anna'),('b2222222-2222-4222-8222-222222222222','bea'),
 ('c3333333-3333-4333-8333-333333333333','carl'),('d4444444-4444-4444-8444-444444444444','dora'),
 ('e5555555-5555-4555-8555-555555555555','eve')) t(u,n);
insert into public.dogs(id,owner_id,name) values
 ('a0000000-0000-4000-8000-00000000000a','a1111111-1111-4111-8111-111111111111','Ayla'),
 ('b0000000-0000-4000-8000-00000000000b','b2222222-2222-4222-8222-222222222222','Luna'),
 ('c0000000-0000-4000-8000-00000000000c','c3333333-3333-4333-8333-333333333333','Rex');

set local role authenticated;
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.g('create','{"groupId":"10000000-0000-4000-8000-000000000001","title":"Verein","displayName":"Anna"}');
create temporary table qa_code as select pg_temp.j('code_create','{"groupId":"10000000-0000-4000-8000-000000000001"}')->>'code' c;
select pg_temp.as_user('b2222222-2222-4222-8222-222222222222');
select pg_temp.j('request', jsonb_build_object('code',(select c from qa_code),'requestId','20000000-0000-4000-8000-000000000002','displayName','Bea'));
select pg_temp.as_user('c3333333-3333-4333-8333-333333333333');
select pg_temp.j('request', jsonb_build_object('code',(select c from qa_code),'requestId','20000000-0000-4000-8000-000000000003','displayName','Carl'));
select pg_temp.as_user('d4444444-4444-4444-8444-444444444444');
select pg_temp.j('request', jsonb_build_object('code',(select c from qa_code),'requestId','20000000-0000-4000-8000-000000000004','displayName','Dora'));
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.j('approve','{"groupId":"10000000-0000-4000-8000-000000000001","requestId":"20000000-0000-4000-8000-000000000002"}');
select pg_temp.j('approve','{"groupId":"10000000-0000-4000-8000-000000000001","requestId":"20000000-0000-4000-8000-000000000003"}');
select pg_temp.j('approve','{"groupId":"10000000-0000-4000-8000-000000000001","requestId":"20000000-0000-4000-8000-000000000004"}');
reset role;
create temporary table qa_m as select user_id, epoch from public.training_private_members where group_id='10000000-0000-4000-8000-000000000001';
grant select on qa_m to authenticated;
update public.qa_sub_flag set on_ = false;
set local role authenticated;
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.j('set_role', jsonb_build_object('groupId','10000000-0000-4000-8000-000000000001','memberUserId','b2222222-2222-4222-8222-222222222222',
 'membershipId',(select epoch from qa_m where user_id='b2222222-2222-4222-8222-222222222222'),'role','organizer'));

-- Ohne Vereinsplan: kein Active, keine Vereinsrechte
select pg_temp.fails('ohne Abo kein Gruppentraining','TRACKING_ACTIVE_REQUIRED', $$select pg_temp.start('30000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-00000000000a')$$);
select pg_temp.ok('ohne Plan: Status leer',
 (select (r->>'clubRights')::boolean = false and (r->>'clubPlus')::boolean = false and jsonb_array_length(r->'ownedPlans') = 0
  from (select pg_temp.c('my_status','{}') r) x));
select pg_temp.ok('Gruppenstatus ohne Plan', pg_temp.c('group_status','{"groupId":"10000000-0000-4000-8000-000000000001"}')->'club' = 'null'::jsonb);
select pg_temp.fails('App kann sich keinen Plan geben','permission denied for function club_plan_admin_v1',
 $$select public.club_plan_admin_v1('grant','{"groupId":"10000000-0000-4000-8000-000000000001","tier":"club","seatLimit":6,"activeUntil":"2099-01-01"}')$$);
select pg_temp.fails('App kann club_plans nicht lesen','permission denied for table club_plans', $$select count(*) from public.club_plans$$);

-- Verein mit 2 Plätzen: Anna (Platz 1) und Bea (Organisatorin)
reset role;
select public.club_plan_admin_v1('grant','{"groupId":"10000000-0000-4000-8000-000000000001","tier":"club","seatLimit":2,"activeUntil":"2099-01-01T00:00:00Z","notes":"Gratis-Aktion"}');
select pg_temp.ok('Inhaberin und Organisatorin haben Vereinsrechte',
 public.club_rights_active('a1111111-1111-4111-8111-111111111111') and public.club_rights_active('b2222222-2222-4222-8222-222222222222'));
select pg_temp.ok('Mitglied ohne Rolle hat keine Vereinsrechte', not public.club_rights_active('c3333333-3333-4333-8333-333333333333'));
select pg_temp.ok('Verein gibt kein persönliches Active',
 not public.is_pro_member('a1111111-1111-4111-8111-111111111111') and not public.is_pro_member('b2222222-2222-4222-8222-222222222222')
 and not public.club_plus_member_active('b2222222-2222-4222-8222-222222222222'));
set local role authenticated;
select pg_temp.as_user('b2222222-2222-4222-8222-222222222222');
select pg_temp.ok('Organisatorin kann Gruppentraining starten',
 pg_temp.start('30000000-0000-4000-8000-000000000002','b0000000-0000-4000-8000-00000000000b') ? 'session');
select pg_temp.ok('Organisatorin sieht Plätze',
 (select (r->'club'->>'seatLimit')::int = 2 and (r->'club'->>'seatsUsed')::int = 2 and (r->'club'->>'mySeat')::boolean
  from (select pg_temp.c('group_status','{"groupId":"10000000-0000-4000-8000-000000000001"}') r) x));
select pg_temp.ok('Organisatorin sieht, wer einen Platz hat',
 (select r->'club'->'seatUserIds' = '["a1111111-1111-4111-8111-111111111111","b2222222-2222-4222-8222-222222222222"]'::jsonb
  from (select pg_temp.c('group_status','{"groupId":"10000000-0000-4000-8000-000000000001"}') r) x));
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.ok('Inhaberin: eigener Plan im Status',
 (select (r->>'clubRights')::boolean and not (r->>'clubPlus')::boolean and jsonb_array_length(r->'ownedPlans') = 1
  and r->'ownedPlans'->0->>'tier' = 'club' from (select pg_temp.c('my_status','{}') r) x));
select pg_temp.ok('Platz gilt auch für eine weitere Gruppe',
 pg_temp.g('create','{"groupId":"10000000-0000-4000-8000-000000000002","title":"Fährtengruppe Samstag","displayName":"Anna"}') ? 'group');
select pg_temp.as_user('c3333333-3333-4333-8333-333333333333');
select pg_temp.ok('Mitglied sieht keine Zahlen',
 (select r->'club'->>'tier' = 'club' and not (r->'club'->>'mySeat')::boolean and not (r->'club' ? 'seatLimit') and not (r->'club' ? 'seatUserIds')
  from (select pg_temp.c('group_status','{"groupId":"10000000-0000-4000-8000-000000000001"}') r) x));
select pg_temp.fails('Mitglied ohne Platz startet kein Gruppentraining','GROUP_UNAVAILABLE', $$select pg_temp.start('30000000-0000-4000-8000-000000000003','c0000000-0000-4000-8000-00000000000c')$$);
select pg_temp.as_user('e5555555-5555-4555-8555-555555555555');
select pg_temp.fails('Nicht-Mitglied sieht den Vereinsstatus nicht','CLUB_UNAVAILABLE',
 $$select pg_temp.c('group_status','{"groupId":"10000000-0000-4000-8000-000000000001"}')$$);
select pg_temp.ok('Nicht-Mitglied hat keine Rechte', not (pg_temp.c('my_status','{}')->>'clubRights')::boolean);

-- Limit: dritte Organisatorin (Carl, späterer Beitritt) bekommt keinen Platz
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.j('set_role', jsonb_build_object('groupId','10000000-0000-4000-8000-000000000001','memberUserId','c3333333-3333-4333-8333-333333333333',
 'membershipId',(select epoch from qa_m where user_id='c3333333-3333-4333-8333-333333333333'),'role','organizer'));
reset role;
select pg_temp.ok('über dem Limit keine Vereinsrechte', not public.club_rights_active('c3333333-3333-4333-8333-333333333333')
 and public.club_rights_active('b2222222-2222-4222-8222-222222222222'));
select pg_temp.ok('Plätze gezählt inkl. über Limit', public.club_plan_used((select id from public.club_plans where ended_at is null and group_id='10000000-0000-4000-8000-000000000001')) = 3);

-- Verein Plus mit 3 Plätzen: Anna, Bea, Carl (nach Beitritt), Dora nicht
select public.club_plan_admin_v1('grant','{"groupId":"10000000-0000-4000-8000-000000000001","tier":"club_plus","seatLimit":3,"activeUntil":"2099-01-01T00:00:00Z"}');
select pg_temp.ok('alter Plan beendet, nicht gelöscht',
 (select count(*) from public.club_plans where group_id='10000000-0000-4000-8000-000000000001') = 2
 and (select count(*) from public.club_plans where group_id='10000000-0000-4000-8000-000000000001' and ended_at is null) = 1);
select pg_temp.ok('Plus: Mitglieder bis zur Grenze haben Active und Vereinsrechte',
 public.is_pro_member('c3333333-3333-4333-8333-333333333333') and public.club_plus_member_active('a1111111-1111-4111-8111-111111111111')
 and public.club_rights_active('c3333333-3333-4333-8333-333333333333'));
select pg_temp.ok('Plus: über der Grenze kein Active', not public.is_pro_member('d4444444-4444-4444-8444-444444444444'));
select pg_temp.ok('Plus: Nicht-Mitglied kein Active', not public.is_pro_member('e5555555-5555-4555-8555-555555555555'));

-- Austritt: Carl verlässt die Gruppe, Dora rückt nach
set local role authenticated;
select pg_temp.as_user('c3333333-3333-4333-8333-333333333333');
select pg_temp.g('leave', jsonb_build_object('groupId','10000000-0000-4000-8000-000000000001','membershipId',(select epoch from qa_m where user_id='c3333333-3333-4333-8333-333333333333')));
select pg_temp.ok('nach Austritt kein Active mehr', not (pg_temp.c('my_status','{}')->>'clubPlus')::boolean);
select pg_temp.as_user('d4444444-4444-4444-8444-444444444444');
select pg_temp.ok('nächstes Mitglied rückt nach', (pg_temp.c('my_status','{}')->>'clubPlus')::boolean);

-- Ende: keine Rechte, keine Daten gelöscht
reset role;
create temporary table qa_before as select (select count(*) from public.training_private_members) m, (select count(*) from public.training_private_sessions) s, (select count(*) from public.training_private_groups) g;
select public.club_plan_admin_v1('end','{"groupId":"10000000-0000-4000-8000-000000000001"}');
select pg_temp.ok('nach Ende keine Rechte und kein Active',
 not public.club_rights_active('a1111111-1111-4111-8111-111111111111') and not public.club_rights_active('b2222222-2222-4222-8222-222222222222')
 and not public.is_pro_member('d4444444-4444-4444-8444-444444444444'));
select pg_temp.ok('Gruppen, Mitglieder und Trainings unverändert',
 (select m from qa_before) = (select count(*) from public.training_private_members)
 and (select s from qa_before) = (select count(*) from public.training_private_sessions)
 and (select g from qa_before) = (select count(*) from public.training_private_groups));

-- Abgelaufen (active_until in der Vergangenheit) zählt nicht
insert into public.club_plans(group_id, owner_user_id, tier, seat_limit, source, active_until)
 values ('10000000-0000-4000-8000-000000000001','a1111111-1111-4111-8111-111111111111','club_plus',50,'grant', now() - interval '1 day');
select pg_temp.ok('abgelaufener Plan gibt nichts', not public.club_rights_active('a1111111-1111-4111-8111-111111111111')
 and not public.is_pro_member('b2222222-2222-4222-8222-222222222222'));
select pg_temp.fails('Grant in der Vergangenheit abgelehnt','CLUB_INVALID_REQUEST',
 $$select public.club_plan_admin_v1('grant','{"groupId":"10000000-0000-4000-8000-000000000001","tier":"club","seatLimit":6,"activeUntil":"2000-01-01"}')$$);
select pg_temp.fails('unbekannte Stufe abgelehnt','CLUB_INVALID_REQUEST',
 $$select public.club_plan_admin_v1('grant','{"groupId":"10000000-0000-4000-8000-000000000001","tier":"gold","seatLimit":6,"activeUntil":"2099-01-01"}')$$);

-- Persönliches Active bleibt wirksam, unabhängig vom Vereinsplan
update public.qa_sub_flag set on_ = true;
set local role authenticated;
select pg_temp.as_user('e5555555-5555-4555-8555-555555555555');
select pg_temp.ok('persönliches Active öffnet Gruppenfunktionen wie bisher',
 pg_temp.g('create','{"groupId":"10000000-0000-4000-8000-000000000003","title":"Eves Gruppe","displayName":"Eve"}') ? 'group');

-- Gruppenlimit (20261130190000): 50 normal, bei Verein Plus bis zur Mitgliederzahl
reset role;
select public.club_plan_admin_v1('end','{"groupId":"10000000-0000-4000-8000-000000000001"}');
insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,is_sso_user,is_anonymous)
select gen_random_uuid(),'authenticated','authenticated','club-fill-'||n||'@local.test',now(),'{}','{}',now(),now(),false,false
from generate_series(1, 50 - (select count(*) from public.training_private_members where group_id='10000000-0000-4000-8000-000000000001' and left_at is null)) n;
insert into public.training_private_members(group_id,user_id,epoch,display_name)
select '10000000-0000-4000-8000-000000000001', id, gen_random_uuid(), 'Fill' from auth.users where email like 'club-fill-%';
select pg_temp.ok('Gruppe voll mit 50, Limit ohne Plus = 50',
 (select count(*) from public.training_private_members where group_id='10000000-0000-4000-8000-000000000001' and left_at is null) = 50
 and public.training_private_member_cap('10000000-0000-4000-8000-000000000001') = 50);
set local role authenticated;
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
create temporary table qa_code2 as select pg_temp.j('code_create','{"groupId":"10000000-0000-4000-8000-000000000001"}')->>'code' c;
select pg_temp.as_user('e5555555-5555-4555-8555-555555555555');
select pg_temp.fails('ohne Plus: 51. Beitritt abgelehnt','GROUP_LIMIT',
 $$select pg_temp.j('request', jsonb_build_object('code',(select c from qa_code2),'requestId','20000000-0000-4000-8000-000000000051','displayName','Eve'))$$);
reset role;
select public.club_plan_admin_v1('grant','{"groupId":"10000000-0000-4000-8000-000000000001","tier":"club_plus","seatLimit":60,"activeUntil":"2099-01-01T00:00:00Z"}');
select pg_temp.ok('Plus 60 hebt das Limit auf 60', public.training_private_member_cap('10000000-0000-4000-8000-000000000001') = 60);
set local role authenticated;
select pg_temp.as_user('e5555555-5555-4555-8555-555555555555');
select pg_temp.j('request', jsonb_build_object('code',(select c from qa_code2),'requestId','20000000-0000-4000-8000-000000000051','displayName','Eve'));
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.ok('mit Plus 60: 51. Mitglied aufgenommen',
 pg_temp.j('approve','{"groupId":"10000000-0000-4000-8000-000000000001","requestId":"20000000-0000-4000-8000-000000000051"}') ? 'approved');
reset role;
select public.club_plan_admin_v1('end','{"groupId":"10000000-0000-4000-8000-000000000001"}');
select pg_temp.ok('Plan beendet: Limit wieder 50, niemand wird entfernt',
 public.training_private_member_cap('10000000-0000-4000-8000-000000000001') = 50
 and (select count(*) from public.training_private_members where group_id='10000000-0000-4000-8000-000000000001' and left_at is null) = 51);
select pg_temp.ok('Limit-Helfer nicht für die App',
 not has_function_privilege('authenticated','public.training_private_member_cap(uuid)','EXECUTE'));

-- Freischaltung für Leitungen ohne ACTIVE (20261204200000): Gruppe anlegen + freischalten
reset role;
update public.qa_sub_flag set on_ = false;
insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,is_sso_user,is_anonymous)
values ('f6666666-6666-4666-8666-666666666666','authenticated','authenticated','club-fiona@local.test',now(),'{}','{}',now(),now(),false,false);
set local role authenticated;
select pg_temp.as_user('f6666666-6666-4666-8666-666666666666');
select pg_temp.fails('Leitung ohne ACTIVE kann selbst keine Gruppe erstellen','TRACKING_ACTIVE_REQUIRED',
 $$select pg_temp.g('create','{"groupId":"10000000-0000-4000-8000-000000000009","title":"KV Test","displayName":"Fiona"}')$$);
select pg_temp.fails('App darf create_group nicht aufrufen','permission denied for function club_plan_admin_v1',
 $$select public.club_plan_admin_v1('create_group','{"ownerEmail":"club-fiona@local.test","title":"KV Test","displayName":"Fiona","tier":"club","seatLimit":6,"activeUntil":"2099-01-01"}')$$);
reset role;
select pg_temp.fails('create_group: unbekanntes Konto abgelehnt','CLUB_INVALID_REQUEST',
 $$select public.club_plan_admin_v1('create_group','{"ownerEmail":"niemand@local.test","title":"KV Test","displayName":"Fiona","tier":"club","seatLimit":6,"activeUntil":"2099-01-01"}')$$);
select pg_temp.fails('create_group: ungültige Stufe legt keine Gruppe an','CLUB_INVALID_REQUEST',
 $$select public.club_plan_admin_v1('create_group','{"ownerEmail":"club-fiona@local.test","title":"KV Test","displayName":"Fiona","tier":"gold","seatLimit":6,"activeUntil":"2099-01-01"}')$$);
select pg_temp.ok('nach Fehler keine halbe Gruppe',
 not exists (select 1 from public.training_private_groups where owner_id='f6666666-6666-4666-8666-666666666666'));
create temporary table qa_cg as select public.club_plan_admin_v1('create_group',
 '{"ownerEmail":"CLUB-Fiona@local.test","title":"KV Test","displayName":"Fiona","tier":"club","seatLimit":6,"activeUntil":"2099-01-01T00:00:00Z","notes":"Gratis-Aktion"}') r;
select pg_temp.ok('create_group legt Gruppe mit Besitzerin an und schaltet frei',
 (select (r->>'createdGroup')::boolean and r->>'tier' = 'club' and (r->>'seatLimit')::int = 6 from qa_cg)
 and exists (select 1 from public.training_private_groups g join qa_cg on g.id = (qa_cg.r->>'groupId')::uuid
   where g.owner_id='f6666666-6666-4666-8666-666666666666' and g.title='KV Test' and g.ended_at is null)
 and exists (select 1 from public.training_private_members m join qa_cg on m.group_id = (qa_cg.r->>'groupId')::uuid
   where m.user_id='f6666666-6666-4666-8666-666666666666' and m.display_name='Fiona' and m.left_at is null));
set local role authenticated;
select pg_temp.as_user('f6666666-6666-4666-8666-666666666666');
select pg_temp.ok('Leitung sieht die Gruppe als Besitzerin',
 (select bool_or(x->>'ownerUserId' = 'f6666666-6666-4666-8666-666666666666') from jsonb_array_elements(pg_temp.g('list','{}')->'groups') x));
select pg_temp.ok('Leitung hat Vereinsrechte, aber kein Active',
 (pg_temp.c('my_status','{}')->>'clubRights')::boolean and not (pg_temp.c('my_status','{}')->>'clubPlus')::boolean);
select pg_temp.ok('Leitung kann jetzt weitere Gruppen erstellen',
 pg_temp.g('create','{"groupId":"10000000-0000-4000-8000-000000000009","title":"Fährtengruppe","displayName":"Fiona"}') ? 'group');
reset role;
select pg_temp.fails('create_group mit bestehender Gruppen-ID abgelehnt','CLUB_CONFLICT',
 $$select public.club_plan_admin_v1('create_group','{"groupId":"10000000-0000-4000-8000-000000000009","ownerEmail":"club-fiona@local.test","title":"X","displayName":"Fiona","tier":"club","seatLimit":6,"activeUntil":"2099-01-01"}')$$);
update public.qa_sub_flag set on_ = true;

reset role;
select count(*) as club_assertions from qa_assertions;
rollback;
