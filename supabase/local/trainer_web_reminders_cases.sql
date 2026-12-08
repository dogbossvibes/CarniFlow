-- LOCAL ONLY: local Docker/Unix socket. All fixtures roll back.
-- Verifies 20261217120000_trainer_web_reminders.sql (Trainer Hub im Browser, Erinnerung).
\set ON_ERROR_STOP on
begin;
do $$ begin if inet_server_addr() is not null then raise exception 'Local Unix socket required'; end if; end $$;
create temporary table qa_assertions(label text);
grant all on qa_assertions to authenticated, anon;
create temporary table qa_ids(k text primary key, v uuid);
grant all on qa_ids to authenticated;
create temporary table qa_json(k text primary key, v jsonb);
grant all on qa_json to authenticated;
create function pg_temp.ok(label text, condition boolean) returns void language plpgsql as $$
begin
 if condition is distinct from true then raise exception 'TRAINER_WEB FAIL: %',label; end if;
 insert into qa_assertions values(label);
end $$;
create function pg_temp.as_user(p uuid) returns void language sql as $$
 select set_config('request.jwt.claim.sub', p::text, true), set_config('request.jwt.claims', json_build_object('sub',p,'role','authenticated')::text, true);
$$;

-- LEA leitet Gruppe A, ist Trainerin (ohne Leitung) in Gruppe B (Leitung OTTO).
-- MAX Mitglied in A und B, NINA Mitglied in A (Mitteilungen aus), ZOE fremd, PIA Mitglied in C (beendet, Leitung LEA).
insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,is_sso_user,is_anonymous)
select u, 'authenticated','authenticated', 'ta-'||n||'@local.test', now(),'{}','{}',now(),now(),false,false
from (values
 ('11111111-1111-1111-1111-1111111ab001'::uuid,'lea'),('22222222-2222-2222-2222-2222222ab002','max'),
 ('33333333-3333-3333-3333-3333333ab003','nina'),('44444444-4444-4444-4444-4444444ab004','otto'),
 ('66666666-6666-6666-6666-6666666ab006','zoe'),('77777777-7777-7777-7777-7777777ab007','pia')) t(u,n);
insert into public.profiles(id,full_name,username,role,push_token,locale) values
 ('11111111-1111-1111-1111-1111111ab001','Lea Test','talea','user','tok-lea','de-CH'),
 ('22222222-2222-2222-2222-2222222ab002','Max Test','tamax','user','tok-max','fr-CH'),
 ('33333333-3333-3333-3333-3333333ab003','Nina Test','tanina','user','tok-nina','de-CH'),
 ('44444444-4444-4444-4444-4444444ab004','Otto Test','taotto','user','tok-otto','de-CH'),
 ('66666666-6666-6666-6666-6666666ab006','Zoe Test','tazoe','user','tok-z','de-CH'),
 ('77777777-7777-7777-7777-7777777ab007','Pia Test','tapia','user','tok-p','de-CH');
insert into public.training_private_groups(id,owner_id,title,create_request,ended_at) values
 ('9c000000-0000-0000-0000-00000000ab0a','11111111-1111-1111-1111-1111111ab001','Welpen Mittwoch','{}',null),
 ('9c000000-0000-0000-0000-00000000ab0b','44444444-4444-4444-4444-4444444ab004','Fährte Bern','{}',null),
 ('9c000000-0000-0000-0000-00000000ab0c','11111111-1111-1111-1111-1111111ab001','Alter Kurs','{}',now());
insert into public.training_private_members(group_id,user_id,epoch,display_name,role,is_trainer,left_at) values
 ('9c000000-0000-0000-0000-00000000ab0a','11111111-1111-1111-1111-1111111ab001',gen_random_uuid(),'Lea','member',false,null),
 ('9c000000-0000-0000-0000-00000000ab0a','22222222-2222-2222-2222-2222222ab002',gen_random_uuid(),'Max','member',false,null),
 ('9c000000-0000-0000-0000-00000000ab0a','33333333-3333-3333-3333-3333333ab003',gen_random_uuid(),'Nina','member',false,null),
 ('9c000000-0000-0000-0000-00000000ab0b','44444444-4444-4444-4444-4444444ab004',gen_random_uuid(),'Otto','member',false,null),
 ('9c000000-0000-0000-0000-00000000ab0b','11111111-1111-1111-1111-1111111ab001',gen_random_uuid(),'Lea T.','member',true,null),
 ('9c000000-0000-0000-0000-00000000ab0b','22222222-2222-2222-2222-2222222ab002',gen_random_uuid(),'Max','member',false,null),
 ('9c000000-0000-0000-0000-00000000ab0c','11111111-1111-1111-1111-1111111ab001',gen_random_uuid(),'Lea','member',false,null),
 ('9c000000-0000-0000-0000-00000000ab0c','77777777-7777-7777-7777-7777777ab007',gen_random_uuid(),'Pia','member',false,null);

-- Kurs «Welpen Mittwoch» (Leitung LEA): 3 gehaltene Termine, 1 kommender, 1 abgesagter, 1 Entwurf.
-- In Gruppe B ist LEA nur Trainerin (Leitung OTTO).
insert into public.training_private_plans(id,group_id,created_by,title,starts_at,status,request) values
 ('7c000000-0000-4000-8000-000000000001','9c000000-0000-0000-0000-00000000ab0a','11111111-1111-1111-1111-1111111ab001','Termin 1', now() - interval '21 days','done','{}'),
 ('7c000000-0000-4000-8000-000000000002','9c000000-0000-0000-0000-00000000ab0a','11111111-1111-1111-1111-1111111ab001','Termin 2', now() - interval '14 days','done','{}'),
 ('7c000000-0000-4000-8000-000000000003','9c000000-0000-0000-0000-00000000ab0a','11111111-1111-1111-1111-1111111ab001','Termin 3', now() - interval '1 hour','started','{}'),
 ('7c000000-0000-4000-8000-000000000004','9c000000-0000-0000-0000-00000000ab0a','11111111-1111-1111-1111-1111111ab001','Termin 4', now() + interval '7 days','published','{}'),
 ('7c000000-0000-4000-8000-000000000005','9c000000-0000-0000-0000-00000000ab0a','11111111-1111-1111-1111-1111111ab001','Abgesagt', now() - interval '7 days','cancelled','{}'),
 ('7c000000-0000-4000-8000-000000000006','9c000000-0000-0000-0000-00000000ab0a','11111111-1111-1111-1111-1111111ab001','Entwurf', now() + interval '14 days','draft','{}'),
 ('7c000000-0000-4000-8000-000000000007','9c000000-0000-0000-0000-00000000ab0b','44444444-4444-4444-4444-4444444ab004','Fährte', now() - interval '1 hour','started','{}');
insert into public.training_private_plan_entries(id,plan_id,position,handler_id,handler_response) values
 ('7d000000-0000-4000-8000-000000000001','7c000000-0000-4000-8000-000000000003',1,'33333333-3333-3333-3333-3333333ab003','no');
-- MAX hat Termin 4 zugesagt, NINA abgesagt (nur «nein»).
insert into public.training_private_plan_entries(id,plan_id,position,handler_id,handler_response) values
 ('7d000000-0000-4000-8000-000000000002','7c000000-0000-4000-8000-000000000004',1,'22222222-2222-2222-2222-2222222ab002','yes'),
 ('7d000000-0000-4000-8000-000000000003','7c000000-0000-4000-8000-000000000004',2,'33333333-3333-3333-3333-3333333ab003','no');

set local role authenticated;

-- Zugang
select pg_temp.as_user('11111111-1111-1111-1111-1111111ab001');
select pg_temp.ok('lead: trainer web yes', (public.web_access_v2()->>'trainer')::boolean and public.web_access_v2()->>'version' = '2');
select pg_temp.as_user('44444444-4444-4444-4444-4444444ab004');
select pg_temp.ok('owner B: trainer web yes', (public.web_access_v2()->>'trainer')::boolean);
select pg_temp.as_user('22222222-2222-2222-2222-2222222ab002');
select pg_temp.ok('member: trainer web no', not (public.web_access_v2()->>'trainer')::boolean);
select pg_temp.as_user('77777777-7777-7777-7777-7777777ab007');
select pg_temp.ok('member of ended group: no', not (public.web_access_v2()->>'trainer')::boolean);

-- Erinnerung setzen
select pg_temp.as_user('22222222-2222-2222-2222-2222222ab002');
select pg_temp.ok('member cannot set reminder', public.plan_reminder_set('7c000000-0000-4000-8000-000000000004',1440)->>'error' = 'no_access');
select pg_temp.ok('member reads reminder (none)', public.plan_reminder_get('7c000000-0000-4000-8000-000000000004')->'minutes' = 'null'::jsonb);
select pg_temp.as_user('66666666-6666-6666-6666-6666666ab006');
select pg_temp.ok('outsider reads nothing', public.plan_reminder_get('7c000000-0000-4000-8000-000000000004') is null);
select pg_temp.as_user('11111111-1111-1111-1111-1111111ab001');
select pg_temp.ok('invalid minutes refused', public.plan_reminder_set('7c000000-0000-4000-8000-000000000004',5)->>'error' = 'invalid');
select pg_temp.ok('done plan closed', public.plan_reminder_set('7c000000-0000-4000-8000-000000000001',60)->>'error' = 'closed');
select pg_temp.ok('lead sets 1 day', (public.plan_reminder_set('7c000000-0000-4000-8000-000000000004',1440)->>'ok')::boolean);
select pg_temp.ok('lead sets on draft', (public.plan_reminder_set('7c000000-0000-4000-8000-000000000006',60)->>'ok')::boolean);
select pg_temp.as_user('11111111-1111-1111-1111-1111111ab001');
select pg_temp.ok('trainer in B: started plan closed', (public.plan_reminder_set('7c000000-0000-4000-8000-000000000007',60)->>'error') = 'closed');

-- Mindestquote + Tabelle
select pg_temp.ok('min present set', (public.course_min_present_set('9c000000-0000-0000-0000-00000000ab0a',2)->>'ok')::boolean);
select pg_temp.ok('min present invalid', public.course_min_present_set('9c000000-0000-0000-0000-00000000ab0a',0)->>'error' = 'invalid');
select public.plan_attendance_set('7c000000-0000-4000-8000-000000000001','22222222-2222-2222-2222-2222222ab002','present');
select public.plan_attendance_set('7c000000-0000-4000-8000-000000000002','33333333-3333-3333-3333-3333333ab003','excused');
insert into qa_json select 'm', public.course_attendance_matrix('9c000000-0000-0000-0000-00000000ab0a');
select pg_temp.ok('matrix plans exclude draft+cancelled', jsonb_array_length((select v from qa_json where k='m')->'plans') = 4);
select pg_temp.ok('matrix people without lead', (select string_agg(x->>'name', ',' order by x->>'name') from jsonb_array_elements((select v from qa_json where k='m')->'people') x) = 'Max,Nina');
select pg_temp.ok('matrix marks', (select v from qa_json where k='m') #>> '{people,0,marks,7c000000-0000-4000-8000-000000000001}' = 'present'
  and (select v from qa_json where k='m') #>> '{people,1,marks,7c000000-0000-4000-8000-000000000002}' = 'excused');
select pg_temp.ok('matrix min + reminder', ((select v from qa_json where k='m')->>'min_present')::int = 2
  and (select v from qa_json where k='m') #>> '{plans,3,reminder_minutes}' = '1440');
select pg_temp.ok('confirmation has min', (public.course_confirmation('9c000000-0000-0000-0000-00000000ab0a','22222222-2222-2222-2222-2222222ab002')->>'min_present')::int = 2);
select pg_temp.as_user('22222222-2222-2222-2222-2222222ab002');
select pg_temp.ok('member: no matrix', public.course_attendance_matrix('9c000000-0000-0000-0000-00000000ab0a') is null);
select pg_temp.ok('member: no min set', public.course_min_present_set('9c000000-0000-0000-0000-00000000ab0a',3)->>'error' = 'no_access');

-- Übersicht: Mitteilung an A
select pg_temp.as_user('11111111-1111-1111-1111-1111111ab001');
select public.group_announce(array['9c000000-0000-0000-0000-00000000ab0a'::uuid,'9c000000-0000-0000-0000-00000000ab0b'::uuid], 'Halle', 'Montag in der Halle', null);
insert into qa_json select 'o', public.trainer_web_overview();
select pg_temp.ok('overview one row for 2 groups', jsonb_array_length((select v from qa_json where k='o')->'announcements') = 1
  and ((select v from qa_json where k='o') #>> '{announcements,0,groups}')::int = 2
  and (select v from qa_json where k='o') #>> '{announcements,0,title}' = 'Halle');
select pg_temp.ok('overview has no names', position('Max' in (select v::text from qa_json where k='o')) = 0);
select pg_temp.as_user('22222222-2222-2222-2222-2222222ab002');
select pg_temp.ok('member overview empty', jsonb_array_length(public.trainer_web_overview()->'announcements') = 0);

-- Versand
reset role;
delete from public.group_notify_outbox where kind = 'plan_reminder';
select pg_temp.ok('not yet due (7 days, 1 day before)', public.plan_reminders_run() = 0);
update public.training_private_plans set starts_at = now() + interval '20 hours' where id = '7c000000-0000-4000-8000-000000000004';
select pg_temp.ok('reset on time change', (select reminder_sent_at is null from public.training_private_plans where id='7c000000-0000-4000-8000-000000000004'));
select pg_temp.ok('due: one reminder', public.plan_reminders_run() = 1);
select pg_temp.ok('due: only max (nina said no, lea leads)', (select count(*) from public.group_notify_outbox where kind='plan_reminder' and user_id='22222222-2222-2222-2222-2222222ab002') = 1);
select pg_temp.ok('text fr morgen/demain or today', (select body from public.group_notify_outbox where kind='plan_reminder') ~ '^« Termin 4 » (aujourd’hui|demain) à \d\d:\d\d\.$');
select pg_temp.ok('payload opens plan', (select data->>'planId' from public.group_notify_outbox where kind='plan_reminder') = '7c000000-0000-4000-8000-000000000004');
select pg_temp.ok('only once', public.plan_reminders_run() = 0);
update public.training_private_plans set starts_at = now() + interval '21 hours' where id = '7c000000-0000-4000-8000-000000000004';
select pg_temp.ok('time change: once more', public.plan_reminders_run() = 1);
update public.training_private_plans set starts_at = now() + interval '30 minutes', reminder_minutes = 60 where id = '7c000000-0000-4000-8000-000000000006';
select pg_temp.ok('draft never sends', public.plan_reminders_run() = 0);
update public.group_notify_settings set plans = false where user_id = '22222222-2222-2222-2222-2222222ab002';
insert into public.group_notify_settings(user_id, plans) select '22222222-2222-2222-2222-2222222ab002', false
  where not exists (select 1 from public.group_notify_settings where user_id='22222222-2222-2222-2222-2222222ab002');
update public.training_private_plans set starts_at = now() + interval '22 hours' where id = '7c000000-0000-4000-8000-000000000004';
select pg_temp.ok('switch off respected', public.plan_reminders_run() = 0);
select pg_temp.ok('german text', (public.plan_reminder_text('de-CH','A','G', '2026-12-10 17:00+00', '2026-12-09 08:00+00')->>'body') = '«A» morgen um 18:00.'
  and (public.plan_reminder_text('de-CH','A','G', '2026-12-12 17:00+00', '2026-12-09 08:00+00')->>'body') = '«A» am 12.12. um 18:00.');
select pg_temp.ok('run not callable by clients', not has_function_privilege('authenticated','public.plan_reminders_run()','EXECUTE'));
select pg_temp.ok('old club rpc kept', has_function_privilege('authenticated','public.club_web_access_v1()','EXECUTE'));

select 'TRAINER_WEB|PASS|assertions=' || count(*) from qa_assertions;
rollback;
