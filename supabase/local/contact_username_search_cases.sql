-- LOCAL ONLY: local Docker/Unix socket. All fixtures roll back.
-- Verifies 20261209130000_contact_username_search.sql on top of
-- 20261111220000_contact_requests.sql, as changed by
-- 20261211090000_contact_username_search_username_only.sql:
-- strangers only see the username, display_name is always null.
\set ON_ERROR_STOP on
begin;
do $$ begin if inet_server_addr() is not null then raise exception 'Local Unix socket required'; end if; end $$;
create temporary table qa_assertions(label text);
grant all on qa_assertions to authenticated, anon;
create function pg_temp.ok(label text, condition boolean) returns void language plpgsql as $$
begin
 if condition is distinct from true then raise exception 'SEARCH FAIL: %',label; end if;
 insert into qa_assertions values(label);
end $$;
create function pg_temp.as_user(p uuid) returns void language sql as $$
 select set_config('request.jwt.claim.sub', p::text, true), set_config('request.jwt.claims', json_build_object('sub',p,'role','authenticated')::text, true);
$$;
create function pg_temp.limited(q text) returns boolean language plpgsql as $$
begin
 perform * from public.contact_username_search(q);
 return false;
exception when others then
 return sqlerrm = 'contact_search_rate_limited';
end $$;
create function pg_temp.names(q text) returns text language sql as $$
 select coalesce(string_agg(username, ',' order by ord), '') from (
  select s.username, s.ord from public.contact_username_search(q) with ordinality as s(username, display_name, ord)) s;
$$;

-- SUCHER, NEBEL (Treffer), NEBELHORN, NEBULUS (ohne Anzeigename), VERSTECKT (Schalter aus),
-- BLOCKIERT (von Sucherin blockiert), BLOCKER (blockiert Sucherin), UNTER (Unterstrich im Namen).
insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,is_sso_user,is_anonymous)
select u, 'authenticated','authenticated', 'us-'||n||'@local.test', now(),'{}','{}',now(),now(),false,false
from (values
 ('a1111111-0000-0000-0000-000000000001'::uuid,'sucher'),('a1111111-0000-0000-0000-000000000002','nebel'),
 ('a1111111-0000-0000-0000-000000000003','nebelhorn'),('a1111111-0000-0000-0000-000000000004','nebulus'),
 ('a1111111-0000-0000-0000-000000000005','versteckt'),('a1111111-0000-0000-0000-000000000006','blockiert'),
 ('a1111111-0000-0000-0000-000000000007','blocker'),('a1111111-0000-0000-0000-000000000008','unter')) t(u,n);
insert into public.profiles(id,full_name,username,role) values
 ('a1111111-0000-0000-0000-000000000001','Sucher Test','qsnebsucher','user'),
 ('a1111111-0000-0000-0000-000000000002','Nebel Test','qsneb','user'),
 ('a1111111-0000-0000-0000-000000000003','Horn Test','qsnebelhorn','user'),
 ('a1111111-0000-0000-0000-000000000004','  ','qsnebulus','user'),
 ('a1111111-0000-0000-0000-000000000005','Versteckt Test','qsnebversteckt','user'),
 ('a1111111-0000-0000-0000-000000000006','Blockiert Test','qsnebblockiert','user'),
 ('a1111111-0000-0000-0000-000000000007','Blocker Test','qsnebblocker','user'),
 ('a1111111-0000-0000-0000-000000000008','Unter Test','qsx_y','user');
update public.profiles set contact_requests_by_username = false where id = 'a1111111-0000-0000-0000-000000000005';
insert into public.contact_blocks(blocker_id,blocked_id) values
 ('a1111111-0000-0000-0000-000000000001','a1111111-0000-0000-0000-000000000006'),
 ('a1111111-0000-0000-0000-000000000007','a1111111-0000-0000-0000-000000000001');
-- 12 weitere Treffer für die Obergrenze.
insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,is_sso_user,is_anonymous)
select ('a2222222-0000-0000-0000-0000000001'||lpad(i::text,2,'0'))::uuid,'authenticated','authenticated','us-m'||i||'@local.test',now(),'{}','{}',now(),now(),false,false from generate_series(1,12) i;
insert into public.profiles(id,full_name,username,role)
select ('a2222222-0000-0000-0000-0000000001'||lpad(i::text,2,'0'))::uuid,'Menge '||i,'qsmenge'||lpad(i::text,2,'0'),'user' from generate_series(1,12) i;

-- ── Rechte ─────────────────────────────────────────────────────────────
select pg_temp.ok('anon cannot search', not has_function_privilege('anon','public.contact_username_search(text)','execute'));
select pg_temp.ok('authenticated can search', has_function_privilege('authenticated','public.contact_username_search(text)','execute'));
select pg_temp.ok('quota table is closed to app roles',
 not has_table_privilege('authenticated','public.contact_search_quota','select')
 and not has_table_privilege('authenticated','public.contact_search_quota','insert')
 and not has_table_privilege('anon','public.contact_search_quota','select'));
-- Signatur bleibt für ausgelieferte Apps gleich; display_name ist aber immer leer.
select pg_temp.ok('only the username column carries data, no other personal fields',
 pg_get_function_result('public.contact_username_search(text)'::regprocedure) = 'TABLE(username text, display_name text)');
select pg_temp.ok('function is security definer with fixed search_path',
 (select prosecdef and proconfig @> array['search_path=pg_catalog, public'] from pg_proc where oid = 'public.contact_username_search(text)'::regprocedure));

set local role authenticated;
select pg_temp.as_user('a1111111-0000-0000-0000-000000000001');

-- ── Treffer ───────────────────────────────────────────────────────────
select pg_temp.ok('prefix search, exact first, self/hidden/blocked excluded',
 pg_temp.names('qsneb') = 'qsneb,qsnebulus,qsnebelhorn');
select pg_temp.ok('case-insensitive and leading @ allowed', pg_temp.names('@QSNEBEL') = 'qsnebelhorn');
select pg_temp.ok('display name is never returned to strangers',
 (select count(*) from public.contact_username_search('qsneb') where username = 'qsneb') = 1
 and (select display_name from public.contact_username_search('qsneb') where username = 'qsneb') is null
 and (select display_name from public.contact_username_search('qsnebulus')) is null
 and not exists (select 1 from public.contact_username_search('qsmenge') where display_name is not null));
select pg_temp.ok('profile name does not leak in any column',
 not exists (select 1 from public.contact_username_search('qsneb') s
  where s::text ilike '%Nebel Test%' or s::text ilike '%Horn Test%'));
select pg_temp.ok('hidden profile not found even by exact name', pg_temp.names('qsnebversteckt') = '');
select pg_temp.ok('person I blocked is not found', pg_temp.names('qsnebblockiert') = '');
select pg_temp.ok('person who blocked me is not found', pg_temp.names('qsnebblocker') = '');
select pg_temp.ok('own account is not found', pg_temp.names('qsnebsucher') = '');
select pg_temp.ok('underscore is not a wildcard', pg_temp.names('qsx_') = 'qsx_y' and pg_temp.names('qsxa') = '');
select pg_temp.ok('percent is not a wildcard', pg_temp.names('qs%') = '');
select pg_temp.ok('at most 10 results', (select count(*) from public.contact_username_search('qsmenge')) = 10);
select pg_temp.ok('no match gives empty list', pg_temp.names('qszzz') = '');
select pg_temp.as_user('a1111111-0000-0000-0000-000000000006');
select pg_temp.ok('the blocked person does not find me either', pg_temp.names('qsnebsucher') = '');
select pg_temp.as_user('a1111111-0000-0000-0000-000000000007');
select pg_temp.ok('blocker does not find the blocked person', pg_temp.names('qsnebsucher') = '');
select pg_temp.as_user('a1111111-0000-0000-0000-000000000001');

-- ── Kurze Eingaben zählen nicht ───────────────────────────────────────
reset role;
delete from public.contact_search_quota where user_id = 'a1111111-0000-0000-0000-000000000001';
set local role authenticated;
select pg_temp.ok('under 3 characters gives nothing', pg_temp.names('qs') = '' and pg_temp.names('@q') = '' and pg_temp.names('   ') = '');
select pg_temp.ok('over 30 characters gives nothing', pg_temp.names(repeat('q', 31)) = '');
reset role;
select pg_temp.ok('short input does not use the quota',
 not exists (select 1 from public.contact_search_quota where user_id = 'a1111111-0000-0000-0000-000000000001'));
set local role authenticated;

-- ── Minutenlimit ──────────────────────────────────────────────────────
select pg_temp.ok('30 searches per minute are possible',
 (select count(*) from generate_series(1,30) i where not pg_temp.limited('qsneb')) = 30);
select pg_temp.ok('the 31st search in a minute is refused', pg_temp.limited('qsneb'));
reset role;
update public.contact_search_quota set minute_start = now() - interval '2 minutes'
 where user_id = 'a1111111-0000-0000-0000-000000000001';
set local role authenticated;
select pg_temp.ok('after a minute searching works again', not pg_temp.limited('qsneb'));

-- ── Tageslimit ────────────────────────────────────────────────────────
reset role;
update public.contact_search_quota set minute_start = now() - interval '2 minutes', minute_count = 0, day_count = 300
 where user_id = 'a1111111-0000-0000-0000-000000000001';
set local role authenticated;
select pg_temp.ok('more than 300 searches per day are refused', pg_temp.limited('qsneb'));
reset role;
update public.contact_search_quota set day_start = now() - interval '25 hours'
 where user_id = 'a1111111-0000-0000-0000-000000000001';
set local role authenticated;
select pg_temp.ok('after 24 hours searching works again', not pg_temp.limited('qsneb'));

-- ── Andere Konten sind vom Limit nicht betroffen ──────────────────────
select pg_temp.as_user('a1111111-0000-0000-0000-000000000003');
select pg_temp.ok('limit is per account', pg_temp.names('qsneb') = 'qsneb,qsnebulus,qsnebsucher,qsnebblocker,qsnebblockiert');

-- ── Bestehender Weg bleibt: Anfrage über exakten Benutzernamen ────────
select pg_temp.ok('existing exact username request still works', public.contact_request_send('username','qsneb') = 'sent');

reset role;
select 'CONTACT_USERNAME_SEARCH|PASS|assertions='||count(*) from qa_assertions;
rollback;
