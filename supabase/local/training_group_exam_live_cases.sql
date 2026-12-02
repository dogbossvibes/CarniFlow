-- LOCAL ONLY: local Docker/Unix socket. All fixtures roll back.
-- Verifies 20261204120000_training_group_exam_live.sql (Signale + Kanalrechte) mit einem lokalen Realtime-Ersatz.
-- Ohne echtes Realtime: realtime.send und realtime.topic sind hier Attrappen.
\set ON_ERROR_STOP on
begin;
do $$ begin if inet_server_addr() is not null then raise exception 'Local Unix socket required'; end if; end $$;
create temporary table qa_assertions(label text);
grant all on qa_assertions to authenticated, anon;
create function pg_temp.ok(label text, condition boolean) returns void language plpgsql as $$
begin
 if condition is distinct from true then raise exception 'EXAM FAIL: %',label; end if;
 insert into qa_assertions values(label);
end $$;
create function pg_temp.fails(label text, expected text, command text) returns void language plpgsql as $$
declare got text := null;
begin
 begin execute command; exception when others then got := sqlerrm; end;
 if got is distinct from expected then raise exception 'EXAM FAIL: % (expected %, got %)', label, expected, coalesce(got,'success'); end if;
 insert into qa_assertions values(label);
end $$;
create function pg_temp.as_user(p uuid) returns void language sql as $$
 select set_config('request.jwt.claim.sub', p::text, true), set_config('request.jwt.claims', json_build_object('sub',p,'role','authenticated')::text, true);
$$;
create function pg_temp.g(a text, r jsonb) returns jsonb language sql as $$ select public.training_group_v1(a, r) $$;
create function pg_temp.j(a text, r jsonb) returns jsonb language sql as $$ select public.training_group_join_v1(a, r) $$;
create function pg_temp.x(a text, r jsonb) returns jsonb language sql as $$ select public.training_group_exam_v1(a, r) $$;
create function pg_temp.gr(a text, r jsonb) returns jsonb language sql as $$ select public.training_group_exam_ground_v1(a, r) $$;
create or replace function public.subscription_verified_initiator_v1() returns boolean language sql stable as $$ select true $$;
grant execute on function public.subscription_verified_initiator_v1() to authenticated;

-- 1) Ohne Realtime-Schema: Speichern klappt trotzdem (Signal wird verschluckt)
insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,is_sso_user,is_anonymous)
select u,'authenticated','authenticated','live-'||n||'@local.test',now(),'{}','{}',now(),now(),false,false
from (values ('a1111111-1111-4111-8111-111111111111'::uuid,'anna'),('b2222222-2222-4222-8222-222222222222','bea'),
 ('d4444444-4444-4444-8444-444444444444','dora')) t(u,n);
insert into public.dogs(id,owner_id,name,breed) values ('b0000000-0000-4000-8000-0000000000b1','b2222222-2222-4222-8222-222222222222','Luna',null);
set local role authenticated;
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.g('create','{"groupId":"10000000-0000-4000-8000-000000000001","title":"Verein","displayName":"Anna"}');
create temporary table qa_code as select pg_temp.j('code_create','{"groupId":"10000000-0000-4000-8000-000000000001"}')->>'code' c;
select pg_temp.as_user('b2222222-2222-4222-8222-222222222222');
select pg_temp.j('request', jsonb_build_object('code',(select c from qa_code),'requestId','20000000-0000-4000-8000-000000000002','displayName','Bea'));
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.j('approve','{"groupId":"10000000-0000-4000-8000-000000000001","requestId":"20000000-0000-4000-8000-000000000002"}');
select pg_temp.x('create','{"groupId":"10000000-0000-4000-8000-000000000001","examId":"90000000-0000-4000-8000-000000000001","title":"Herbst","examDate":"2027-05-01","examKinds":["igp"],"practice":false}');
select pg_temp.ok('ohne Realtime: Prüfung trotzdem gespeichert', exists(select 1 from public.training_group_exam_v1('get','{"examId":"90000000-0000-4000-8000-000000000001"}')));
reset role;

-- 2) Realtime-Ersatz anlegen und Migration erneut anwenden (legt die Kanal-Policies an)
create schema if not exists realtime;
create table realtime.messages(id bigserial primary key, topic text not null, extension text not null, event text, payload jsonb, private boolean);
alter table realtime.messages enable row level security;
grant usage on schema realtime to authenticated;
grant select, insert on realtime.messages to authenticated;
grant usage on sequence realtime.messages_id_seq to authenticated;
create function realtime.topic() returns text language sql stable as $$ select current_setting('qa.topic', true) $$;
grant execute on function realtime.topic() to authenticated;
create function realtime.send(payload jsonb, event text, topic text, private boolean) returns void language sql as
 $$ insert into realtime.messages(topic, extension, event, payload, private) values (topic, 'broadcast', event, payload, private) $$;
\i supabase/migrations/20261204120000_training_group_exam_live.sql

select pg_temp.ok('Kanal-Policies angelegt',
 (select count(*) from pg_policies where schemaname='realtime' and tablename='messages' and policyname like 'anyvo_exam_%')=2);
select pg_temp.ok('Signal-Funktion nicht direkt aufrufbar',
 not has_function_privilege('authenticated','public.training_exam_signal(uuid,text)','EXECUTE')
 and has_function_privilege('authenticated','public.training_exam_topic_allowed(text)','EXECUTE'));

set local role authenticated;
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.x('update','{"examId":"90000000-0000-4000-8000-000000000001","title":"Herbstprüfung","examDate":"2027-05-01","examKinds":["igp"],"practice":false}');
reset role;
select pg_temp.ok('Änderung an der Prüfung sendet ein Signal ohne Inhalt',
 (select count(*)=1 and bool_and(topic='exam:90000000-0000-4000-8000-000000000001' and event='changed' and private
   and payload->>'area'='exam' and payload->>'byUserId'='a1111111-1111-4111-8111-111111111111'
   and (select array_agg(k order by k) from jsonb_object_keys(payload) k)=array['area','atMs','byUserId','examId'])
  from realtime.messages));

set local role authenticated;
select pg_temp.as_user('b2222222-2222-4222-8222-222222222222');
select set_config('qa.topic','exam:90000000-0000-4000-8000-000000000001', true);
select pg_temp.ok('Entwurf: Mitglied darf den Kanal nicht lesen',
 public.training_exam_topic_allowed('exam:90000000-0000-4000-8000-000000000001') = false
 and (select count(*) from realtime.messages)=0);
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.ok('Entwurf: Leitung darf', public.training_exam_topic_allowed('exam:90000000-0000-4000-8000-000000000001'));
select pg_temp.x('publish','{"examId":"90000000-0000-4000-8000-000000000001"}');
select pg_temp.gr('save','{"examId":"90000000-0000-4000-8000-000000000001","outline":[{"lat":47.30,"lng":8.50},{"lat":47.30,"lng":8.51},{"lat":47.31,"lng":8.51}],"fields":[],"permissionOk":false}');
select pg_temp.as_user('b2222222-2222-4222-8222-222222222222');
select pg_temp.x('enter','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000001","dogId":"b0000000-0000-4000-8000-0000000000b1","examType":"igp","examLevel":"2"}');
select pg_temp.ok('ausgeschrieben: Mitglied liest die Signale (Prüfung, Gelände, Startliste)',
 (select count(*)>=3 and bool_or(payload->>'area'='ground') and bool_and(payload ? 'examId') from realtime.messages));
insert into realtime.messages(topic, extension) values ('exam:90000000-0000-4000-8000-000000000001', 'presence');
select pg_temp.ok('Mitglied darf anwesend sein (Presence)',
 (select count(*) from realtime.messages where extension='presence')=1);
select pg_temp.fails('Broadcast von Mitgliedern verboten','new row violates row-level security policy for table "messages"',
 $$insert into realtime.messages(topic, extension, payload) values ('exam:90000000-0000-4000-8000-000000000001', 'broadcast', '{"fake":1}')$$);
select set_config('qa.topic','exam:90000000-0000-4000-8000-000000000002', true);
select pg_temp.ok('anderer Kanal: nichts sichtbar', (select count(*) from realtime.messages)=0);
select pg_temp.ok('ungültige Kanäle', not public.training_exam_topic_allowed('exam:xyz') and not public.training_exam_topic_allowed('group:10000000-0000-4000-8000-000000000001')
 and not public.training_exam_topic_allowed(null));
select pg_temp.as_user('d4444444-4444-4444-8444-444444444444');
select set_config('qa.topic','exam:90000000-0000-4000-8000-000000000001', true);
select pg_temp.ok('Nicht-Mitglied: nichts sichtbar', (select count(*) from realtime.messages)=0
 and not public.training_exam_topic_allowed('exam:90000000-0000-4000-8000-000000000001'));
reset role;

-- 3) Senden schlägt fehl: Speichern geht trotzdem durch
create or replace function realtime.send(payload jsonb, event text, topic text, private boolean) returns void language plpgsql as
 $$ begin raise exception 'realtime down'; end $$;
set local role authenticated;
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.ok('Realtime gestört: Speichern klappt',
 (select (pg_temp.x('update','{"examId":"90000000-0000-4000-8000-000000000001","title":"Herbstprüfung 2","examDate":"2027-05-01","examKinds":["igp"],"practice":false}')->'exam'->>'title')='Herbstprüfung 2'));
reset role;

select count(*) as passed_assertions from qa_assertions;
rollback;
