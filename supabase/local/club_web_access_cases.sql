-- LOCAL ONLY: local Docker/Unix socket. All fixtures roll back.
-- Verifies 20261205120000_club_web_access.sql (Browser-Planer nur für Vereine) on top of the club plan chain.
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
 if condition is distinct from true then raise exception 'WEB FAIL: %',label; end if;
 insert into qa_assertions values(label);
end $$;
create function pg_temp.fails(label text, expected text, command text) returns void language plpgsql as $$
declare got text := null;
begin
 begin execute command; exception when others then got := sqlerrm; end;
 if got is distinct from expected then raise exception 'WEB FAIL: % (expected %, got %)', label, expected, coalesce(got,'success'); end if;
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

create function pg_temp.w() returns boolean language sql as $$ select (public.club_web_access_v1()->>'allowed')::boolean $$;
create function pg_temp.w_as(p uuid) returns boolean language plpgsql as $$ begin perform pg_temp.as_user(p); return pg_temp.w(); end $$;

-- Rechte
reset role;
select pg_temp.ok('App darf nur die Zugangsabfrage aufrufen',
 has_function_privilege('authenticated','public.club_web_access_v1()','EXECUTE')
 and not has_function_privilege('anon','public.club_web_access_v1()','EXECUTE')
 and not has_function_privilege('authenticated','public.club_web_access(uuid)','EXECUTE')
 and not has_function_privilege('anon','public.club_web_access(uuid)','EXECUTE'));
set local role authenticated;

-- Ohne Vereinsplan: niemand
select pg_temp.ok('ohne Plan: Inhaberin kein Zugang', not pg_temp.w_as('a1111111-1111-4111-8111-111111111111'));
select pg_temp.ok('ohne Plan: Organisatorin kein Zugang', not pg_temp.w_as('b2222222-2222-4222-8222-222222222222'));
select pg_temp.ok('Antwort nennt keine Plan- oder Gruppendaten',
 (select array_agg(k order by k) from jsonb_object_keys(public.club_web_access_v1()) k) = array['allowed','serverNowMs','version']);
select pg_temp.as_user(null);
select pg_temp.fails('ohne Anmeldung kein Aufruf','CLUB_UNAVAILABLE', $$select public.club_web_access_v1()$$);

-- Verein mit 2 Plätzen: Anna (Platz 1), Bea (Organisatorin)
reset role;
select public.club_plan_admin_v1('grant','{"groupId":"10000000-0000-4000-8000-000000000001","tier":"club","seatLimit":2,"activeUntil":"2099-01-01T00:00:00Z"}');
set local role authenticated;
select pg_temp.ok('Verein: Inhaberin hat Zugang', pg_temp.w_as('a1111111-1111-4111-8111-111111111111'));
select pg_temp.ok('Verein: Organisatorin mit Platz hat Zugang', pg_temp.w_as('b2222222-2222-4222-8222-222222222222'));
select pg_temp.ok('Verein: Mitglied ohne Rolle kein Zugang', not pg_temp.w_as('c3333333-3333-4333-8333-333333333333'));
select pg_temp.ok('Verein: Konto ausserhalb der Gruppe kein Zugang', not pg_temp.w_as('e5555555-5555-4555-8555-555555555555'));

-- Carl wird Organisator, aber Plätze sind voll (2): kein Zugang
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.j('set_role', jsonb_build_object('groupId','10000000-0000-4000-8000-000000000001','memberUserId','c3333333-3333-4333-8333-333333333333',
 'membershipId',(select epoch from qa_m where user_id='c3333333-3333-4333-8333-333333333333'),'role','organizer'));
select pg_temp.ok('Organisator ohne freien Platz kein Zugang', not pg_temp.w_as('c3333333-3333-4333-8333-333333333333'));

-- Verein Plus mit 4 Plätzen: Dora (Mitglied) hat Platz, aber keine Rolle → kein Browser
reset role;
select public.club_plan_admin_v1('grant','{"groupId":"10000000-0000-4000-8000-000000000001","tier":"club_plus","seatLimit":4,"activeUntil":"2099-01-01T00:00:00Z"}');
set local role authenticated;
select pg_temp.ok('Verein Plus: Mitglied mit Platz, aber ohne Rolle kein Zugang', not pg_temp.w_as('d4444444-4444-4444-8444-444444444444'));
reset role;
select pg_temp.ok('(Kontrolle) Dora hat den Verein-Plus-Platz', public.club_plus_member_active('d4444444-4444-4444-8444-444444444444'));
set local role authenticated;
select pg_temp.ok('Verein Plus: Organisator mit Platz hat Zugang', pg_temp.w_as('c3333333-3333-4333-8333-333333333333'));

-- Plan abgelaufen bzw. beendet: niemand
reset role;
update public.club_plans set active_until = now() - interval '1 minute' where ended_at is null;
set local role authenticated;
select pg_temp.ok('abgelaufener Plan: kein Zugang', not pg_temp.w_as('a1111111-1111-4111-8111-111111111111'));
reset role;
update public.club_plans set active_until = '2099-01-01' where ended_at is null;
select public.club_plan_admin_v1('end','{"groupId":"10000000-0000-4000-8000-000000000001"}');
set local role authenticated;
select pg_temp.ok('beendeter Plan: kein Zugang', not pg_temp.w_as('a1111111-1111-4111-8111-111111111111') and not pg_temp.w_as('b2222222-2222-4222-8222-222222222222'));

-- Ausgetretene Organisatorin verliert den Zugang
reset role;
select public.club_plan_admin_v1('grant','{"groupId":"10000000-0000-4000-8000-000000000001","tier":"club","seatLimit":6,"activeUntil":"2099-01-01T00:00:00Z"}');
update public.training_private_members set left_at = now() where group_id='10000000-0000-4000-8000-000000000001' and user_id='b2222222-2222-4222-8222-222222222222';
set local role authenticated;
select pg_temp.ok('ausgetretene Organisatorin kein Zugang', not pg_temp.w_as('b2222222-2222-4222-8222-222222222222'));
select pg_temp.ok('Inhaberin weiter mit Zugang', pg_temp.w_as('a1111111-1111-4111-8111-111111111111'));

reset role;
select count(*) as passed_assertions from qa_assertions;
rollback;
