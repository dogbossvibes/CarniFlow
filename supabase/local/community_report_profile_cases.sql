-- LOCAL ONLY: local Docker/Unix socket. All fixtures roll back.
-- Verifies 20261205120000_community_report_profile.sql
-- (Chat-Sperre nach Blockieren, Meldungen, Profil für Kontakte).
\set ON_ERROR_STOP on
begin;
do $$ begin if inet_server_addr() is not null then raise exception 'Local Unix socket required'; end if; end $$;
create temporary table qa_assertions(label text);
grant all on qa_assertions to authenticated, anon;
create function pg_temp.ok(label text, condition boolean) returns void language plpgsql as $$
begin
 if condition is distinct from true then raise exception 'COMMUNITY FAIL: %',label; end if;
 insert into qa_assertions values(label);
end $$;
create function pg_temp.denied(label text, command text) returns void language plpgsql as $$
declare blocked boolean := false;
begin
 begin execute command; exception when insufficient_privilege then blocked:=true; end;
 perform pg_temp.ok(label,blocked);
end $$;
create function pg_temp.as_user(p uuid) returns void language sql as $$
 select set_config('request.jwt.claim.sub', p::text, true), set_config('request.jwt.claims', json_build_object('sub',p,'role','authenticated')::text, true);
$$;

-- ANNA, BEA (Kontakte), CARL (fremd), DORA (gleiche Gruppe wie Anna), TRAINER, KIM (Trainer-Kundin).
insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,is_sso_user,is_anonymous)
select u, 'authenticated','authenticated', 'cm-'||n||'@local.test', now(),'{}','{}',now(),now(),false,false
from (values
 ('a1111111-1111-1111-1111-11111111c001'::uuid,'anna'),('b2222222-2222-2222-2222-22222222c002','bea'),
 ('c3333333-3333-3333-3333-33333333c003','carl'),('d4444444-4444-4444-4444-44444444c004','dora'),
 ('e5555555-5555-5555-5555-55555555c005','trainer'),('f6666666-6666-6666-6666-66666666c006','kim')) t(u,n);
insert into public.profiles(id,full_name,username,role) values
 ('a1111111-1111-1111-1111-11111111c001','Anna Test','cmanna','user'),
 ('b2222222-2222-2222-2222-22222222c002','Bea Test','cmbea','user'),
 ('c3333333-3333-3333-3333-33333333c003','Carl Test','cmcarl','user'),
 ('d4444444-4444-4444-4444-44444444c004','Dora Test','cmdora','user'),
 ('e5555555-5555-5555-5555-55555555c005','Praxis Test','cmpraxis','trainer'),
 ('f6666666-6666-6666-6666-66666666c006','Kim Test','cmkim','user');

-- Kontakt Anna <-> Bea (beide Richtungen, wie contact_connect_pair), Chat an A->B.
insert into public.connections(id,owner_user_id,connected_user_id,status,connection_type) values
 ('cc000000-0000-0000-0000-00000000c0ab','a1111111-1111-1111-1111-11111111c001','b2222222-2222-2222-2222-22222222c002','accepted','contact'),
 ('cc000000-0000-0000-0000-00000000c0ba','b2222222-2222-2222-2222-22222222c002','a1111111-1111-1111-1111-11111111c001','accepted','contact'),
 ('cc000000-0000-0000-0000-00000000c0e6','f6666666-6666-6666-6666-66666666c006','e5555555-5555-5555-5555-55555555c005','accepted','trainer_client');
insert into public.connection_chats(id,connection_id) values
 ('ca000000-0000-0000-0000-00000000c0ab','cc000000-0000-0000-0000-00000000c0ab'),
 ('ca000000-0000-0000-0000-00000000c0e6','cc000000-0000-0000-0000-00000000c0e6');
insert into public.connection_messages(id,chat_id,sender_id,message_type,content,created_at) values
 ('ce000000-0000-0000-0000-000000000001','ca000000-0000-0000-0000-00000000c0ab','a1111111-1111-1111-1111-11111111c001','text','Hallo Bea', now() - interval '3 minutes'),
 ('ce000000-0000-0000-0000-000000000002','ca000000-0000-0000-0000-00000000c0ab','b2222222-2222-2222-2222-22222222c002','text','Beleidigung', now() - interval '2 minutes');

-- Gruppe von Dora mit Anna als Mitglied; beendete Gruppe mit Carl.
insert into public.training_private_groups(id,owner_id,title,create_request) values
 ('9a000000-0000-0000-0000-00000000c001','d4444444-4444-4444-4444-44444444c004','KV Testdorf','{}'),
 ('9a000000-0000-0000-0000-00000000c002','c3333333-3333-3333-3333-33333333c003','Alte Gruppe','{}');
update public.training_private_groups set ended_at = now() where id = '9a000000-0000-0000-0000-00000000c002';
insert into public.training_private_members(group_id,user_id,epoch,display_name) values
 ('9a000000-0000-0000-0000-00000000c001','a1111111-1111-1111-1111-11111111c001',gen_random_uuid(),'Anna'),
 ('9a000000-0000-0000-0000-00000000c002','a1111111-1111-1111-1111-11111111c001',gen_random_uuid(),'Anna');

-- Annas Hund und Prüfungen (bestanden, nicht bestanden, entfernt).
insert into public.dogs(id,owner_id,name,breed,birth_date,discipline) values
 ('ad000000-0000-0000-0000-00000000c001','a1111111-1111-1111-1111-11111111c001','Ronja','Malinois','2022-04-01','Fährte');
insert into public.dog_exam_results(owner_id,dog_id,client_local_id,exam_date,location,judge,notes,exam_type,exam_type_label,total_points,max_points,passed,deleted_at) values
 ('a1111111-1111-1111-1111-11111111c001','ad000000-0000-0000-0000-00000000c001','cm-e1','2026-10-01','Geheimer Ort','Richter X','privat','fh1','FH 1',92,100,true,null),
 ('a1111111-1111-1111-1111-11111111c001','ad000000-0000-0000-0000-00000000c001','cm-e2','2026-09-01',null,null,null,'fh1','FH 1',40,100,false,null),
 ('a1111111-1111-1111-1111-11111111c001','ad000000-0000-0000-0000-00000000c001','cm-e3','2026-08-01',null,null,null,'fh2','FH 2',95,100,true,now());

set local role authenticated;

-- ── Profil ──────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1111111-1111-1111-1111-11111111c001');
insert into public.community_profiles(user_id) values ('a1111111-1111-1111-1111-11111111c001');
select pg_temp.ok('profile view without toggles hides everything',
  (select (v->'dogs') = 'null'::jsonb and (v->'exams') = 'null'::jsonb and v->>'name' = 'Anna Test'
   from (select public.community_profile_view('a1111111-1111-1111-1111-11111111c001') v) s));
update public.community_profiles set show_dogs = true, show_exams = true, show_groups = true,
  badges = '[{"id":"streakWeeks","tier":2}]', show_badges = true, badges_updated_at = now()
  where user_id = 'a1111111-1111-1111-1111-11111111c001';
select pg_temp.denied('cannot write a profile row for someone else',
  $q$insert into public.community_profiles(user_id) values ('b2222222-2222-2222-2222-22222222c002')$q$);

select pg_temp.as_user('b2222222-2222-2222-2222-22222222c002');
select pg_temp.ok('contact sees dogs', (select jsonb_array_length(public.community_profile_view('a1111111-1111-1111-1111-11111111c001')->'dogs') = 1));
select pg_temp.ok('contact sees only passed, not removed exams',
  (select jsonb_array_length(public.community_profile_view('a1111111-1111-1111-1111-11111111c001')->'exams') = 1));
select pg_temp.ok('exam leaks no location, judge or notes',
  (select not (e ? 'location') and not (e ? 'judge') and not (e ? 'notes') and e->>'type' = 'FH 1'
   from (select public.community_profile_view('a1111111-1111-1111-1111-11111111c001')->'exams'->0 e) s));
select pg_temp.ok('only active groups listed',
  (select public.community_profile_view('a1111111-1111-1111-1111-11111111c001')->'groups' = '["KV Testdorf"]'::jsonb));
select pg_temp.ok('badges snapshot visible',
  (select public.community_profile_view('a1111111-1111-1111-1111-11111111c001')->'badges'->0->>'id' = 'streakWeeks'));
select pg_temp.ok('profile row of others not directly readable',
  (select count(*) = 0 from public.community_profiles where user_id = 'a1111111-1111-1111-1111-11111111c001'));

select pg_temp.as_user('c3333333-3333-3333-3333-33333333c003');
select pg_temp.ok('stranger sees nothing (ended group does not count)',
  public.community_profile_view('a1111111-1111-1111-1111-11111111c001') is null);

select pg_temp.as_user('d4444444-4444-4444-4444-44444444c004');
select pg_temp.ok('group owner sees member profile',
  public.community_profile_view('a1111111-1111-1111-1111-11111111c001') is not null);

-- ── Chat und Meldungen ──────────────────────────────────────────────────────
select pg_temp.as_user('b2222222-2222-2222-2222-22222222c002');
insert into public.connection_messages(chat_id,sender_id,message_type,content)
  values ('ca000000-0000-0000-0000-00000000c0ab','b2222222-2222-2222-2222-22222222c002','text','vor dem Block');
select pg_temp.ok('contact may write before block', true);

select pg_temp.as_user('c3333333-3333-3333-3333-33333333c003');
select pg_temp.ok('stranger cannot report', public.community_report_submit('a1111111-1111-1111-1111-11111111c001','spam') = 'not_allowed');

select pg_temp.as_user('a1111111-1111-1111-1111-11111111c001');
select pg_temp.ok('self report invalid', public.community_report_submit('a1111111-1111-1111-1111-11111111c001','spam') = 'invalid');
select pg_temp.ok('unknown reason invalid', public.community_report_submit('b2222222-2222-2222-2222-22222222c002','nope') = 'invalid');
select pg_temp.ok('own message cannot be reported as the other person''s',
  public.community_report_submit('b2222222-2222-2222-2222-22222222c002','harassment',null,'ce000000-0000-0000-0000-000000000001') = 'not_allowed');
select pg_temp.denied('reports not insertable directly',
  $q$insert into public.community_reports(reporter_id,reported_user_id,source,reason) values (auth.uid(),'b2222222-2222-2222-2222-22222222c002','contact','spam')$q$);
select pg_temp.ok('report message and block',
  public.community_report_submit('b2222222-2222-2222-2222-22222222c002','harassment','  bitte prüfen ','ce000000-0000-0000-0000-000000000002', true) = 'ok');
select pg_temp.ok('report has context up to the message',
  (select jsonb_array_length(context) = 2 and note = 'bitte prüfen' and also_blocked and source = 'chat_message'
   from public.community_reports where reporter_id = auth.uid()));

select pg_temp.as_user('b2222222-2222-2222-2222-22222222c002');
select pg_temp.ok('reported person cannot see the report', (select count(*) = 0 from public.community_reports));
select pg_temp.denied('blocked contact can no longer write',
  $q$insert into public.connection_messages(chat_id,sender_id,message_type,content) values ('ca000000-0000-0000-0000-00000000c0ab','b2222222-2222-2222-2222-22222222c002','text','nach dem Block')$q$);
select pg_temp.ok('history stays readable after block',
  (select count(*) = 3 from public.connection_messages where chat_id = 'ca000000-0000-0000-0000-00000000c0ab'));
select pg_temp.ok('blocked contact sees no profile',
  public.community_profile_view('a1111111-1111-1111-1111-11111111c001') is null);

select pg_temp.as_user('a1111111-1111-1111-1111-11111111c001');
select pg_temp.denied('blocker cannot write either',
  $q$insert into public.connection_messages(chat_id,sender_id,message_type,content) values ('ca000000-0000-0000-0000-00000000c0ab','a1111111-1111-1111-1111-11111111c001','text','x')$q$);
select pg_temp.ok('report after block still possible',
  public.community_report_submit('b2222222-2222-2222-2222-22222222c002','other') = 'ok');
select pg_temp.ok('rate limit after 10 per day', (select bool_and(r = 'ok') from (
  select public.community_report_submit('b2222222-2222-2222-2222-22222222c002','spam') r from generate_series(1,8)) s));
select pg_temp.ok('11th report refused', public.community_report_submit('b2222222-2222-2222-2222-22222222c002','spam') = 'rate_limited');

-- Trainer-Chat bleibt unverändert schreibbar.
select pg_temp.as_user('f6666666-6666-6666-6666-66666666c006');
insert into public.connection_messages(chat_id,sender_id,message_type,content)
  values ('ca000000-0000-0000-0000-00000000c0e6','f6666666-6666-6666-6666-66666666c006','text','Frage an Trainer');
select pg_temp.ok('trainer chat unaffected', true);

select pg_temp.as_user('c3333333-3333-3333-3333-33333333c003');
select pg_temp.ok('outsider learns nothing about foreign chats',
  public.connection_chat_send_allowed('ca000000-0000-0000-0000-00000000c0e6') = false);
select pg_temp.as_user('e5555555-5555-5555-5555-55555555c005');
select pg_temp.ok('trainer chat reports writable', public.connection_chat_send_allowed('ca000000-0000-0000-0000-00000000c0e6'));

reset role;
select 'COMMUNITY_REPORT_PROFILE|PASS|assertions=' || count(*) from qa_assertions;
rollback;
