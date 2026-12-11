-- LOCAL ONLY: local Unix socket. All fixtures roll back.
-- Verifies 20261220120000_club_invite_link.sql on top of baseline and the training-group/club chain.
-- Vereinslink: Codes von Gruppen mit laufendem Vereins-Abo gelten 30 Tage und reichen für die
-- Platzzahl (mindestens 8). Gruppen ohne Abo bleiben bei 24 Stunden und 8 Personen.
\set ON_ERROR_STOP on
begin;
do $$ begin if inet_server_addr() is not null then raise exception 'Local Unix socket required'; end if; end $$;
create temporary table qa_assertions(label text);
grant all on qa_assertions to authenticated, anon;
create function pg_temp.ok(label text, condition boolean) returns void language plpgsql as $$
begin
 if condition is distinct from true then raise exception 'INVITE FAIL: %',label; end if;
 insert into qa_assertions values(label);
end $$;
create function pg_temp.as_user(p uuid) returns void language sql as $$
 select set_config('request.jwt.claim.sub', p::text, true), set_config('request.jwt.claims', json_build_object('sub',p,'role','authenticated')::text, true);
$$;
create function pg_temp.g(a text, r jsonb) returns jsonb language sql as $$ select public.training_group_v1(a, r) $$;
create function pg_temp.j(a text, r jsonb) returns jsonb language sql as $$ select public.training_group_join_v1(a, r) $$;

create table public.qa_sub_flag(on_ boolean not null);
insert into public.qa_sub_flag values (true);
grant select on public.qa_sub_flag to authenticated;
create or replace function public.subscription_verified_initiator_v1() returns boolean language sql stable as $$ select on_ from public.qa_sub_flag $$;
grant execute on function public.subscription_verified_initiator_v1() to authenticated;

select pg_temp.ok('Trigger-Funktion nicht von der App aufrufbar',
 not has_function_privilege('authenticated','public.training_private_club_invite_defaults()','EXECUTE')
 and not has_function_privilege('anon','public.training_private_club_invite_defaults()','EXECUTE'));

insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,is_sso_user,is_anonymous)
select u,'authenticated','authenticated','invite-'||n||'@local.test',now(),'{}','{}',now(),now(),false,false
from (values ('a1111111-1111-4111-8111-111111111111'::uuid,'anna'),('c3333333-3333-4333-8333-333333333333','carl')) t(u,n);

set local role authenticated;
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.g('create','{"groupId":"10000000-0000-4000-8000-000000000001","title":"Verein","displayName":"Anna"}');
select pg_temp.g('create','{"groupId":"10000000-0000-4000-8000-000000000002","title":"Privat","displayName":"Anna"}');
reset role;
-- Altbestand: ein Code, der schon vor dem Abo existierte, bleibt unverändert.
set local role authenticated;
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
create temporary table qa_old as select pg_temp.j('code_create','{"groupId":"10000000-0000-4000-8000-000000000001"}') r;
reset role;
create temporary table qa_old_row as select id, expires_at, max_uses from public.training_private_join_codes where group_id='10000000-0000-4000-8000-000000000001';

insert into public.club_plans(group_id, owner_user_id, tier, seat_limit, source, active_until)
 values ('10000000-0000-4000-8000-000000000001','a1111111-1111-4111-8111-111111111111','club_plus',60,'grant', now() + interval '1 year');

select pg_temp.ok('bestehender Code nicht verändert',
 (select c.max_uses from public.training_private_join_codes c join qa_old_row o using(id)) = 8
 and (select c.expires_at = o.expires_at from public.training_private_join_codes c join qa_old_row o using(id)));

set local role authenticated;
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
create temporary table qa_club as select pg_temp.j('code_create','{"groupId":"10000000-0000-4000-8000-000000000001"}') r;
create temporary table qa_priv as select pg_temp.j('code_create','{"groupId":"10000000-0000-4000-8000-000000000002"}') r;
reset role;

select pg_temp.ok('Vereinscode: 60 Personen, rund 30 Tage (Antwort der App)',
 ((select r from qa_club)->>'maxUses')::int = 60
 and ((select r from qa_club)->>'expiresAtMs')::bigint > (extract(epoch from now() + interval '29 days') * 1000)::bigint
 and ((select r from qa_club)->>'expiresAtMs')::bigint < (extract(epoch from now() + interval '31 days') * 1000)::bigint);
select pg_temp.ok('Gruppe ohne Abo: weiter 24 Stunden und 8 Personen',
 ((select r from qa_priv)->>'maxUses')::int = 8
 and ((select r from qa_priv)->>'expiresAtMs')::bigint < (extract(epoch from now() + interval '25 hours') * 1000)::bigint);

-- Kleines Abo: mindestens 8 wie bisher
update public.club_plans set seat_limit = 6 where group_id='10000000-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
create temporary table qa_small as select pg_temp.j('code_create','{"groupId":"10000000-0000-4000-8000-000000000001"}') r;
reset role;
select pg_temp.ok('Plus 6: mindestens 8 Nutzungen', ((select r from qa_small)->>'maxUses')::int = 8);

-- Vereinscode funktioniert für eine Beitrittsanfrage wie bisher
set local role authenticated;
select pg_temp.as_user('c3333333-3333-4333-8333-333333333333');
select pg_temp.ok('Anfrage mit Vereinscode möglich',
 (pg_temp.j('request', jsonb_build_object('code',(select r->>'code' from qa_small),'requestId','20000000-0000-4000-8000-000000000003','displayName','Carl'))->'request'->>'groupId')
 = '10000000-0000-4000-8000-000000000001');
reset role;

-- Abgelaufenes Abo: wieder 24 Stunden
update public.club_plans set active_until = now() - interval '1 day' where group_id='10000000-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
create temporary table qa_exp as select pg_temp.j('code_create','{"groupId":"10000000-0000-4000-8000-000000000001"}') r;
reset role;
select pg_temp.ok('abgelaufenes Abo: 24 Stunden, 8 Personen',
 ((select r from qa_exp)->>'maxUses')::int = 8
 and ((select r from qa_exp)->>'expiresAtMs')::bigint < (extract(epoch from now() + interval '25 hours') * 1000)::bigint);

select count(*) as invite_assertions from qa_assertions;
rollback;
