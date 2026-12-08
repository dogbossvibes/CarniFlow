-- LOCAL ONLY: local Docker/Unix socket. All fixtures roll back.
-- Verifies 20261216130000_plan_attendance.sql (Kurs mit Anwesenheit).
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
 if condition is distinct from true then raise exception 'ATTENDANCE FAIL: %',label; end if;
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

set local role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-1111111ab001');
select pg_temp.ok('lead marks max present on 1 and 2',
  (public.plan_attendance_set('7c000000-0000-4000-8000-000000000001','22222222-2222-2222-2222-2222222ab002','present')->>'ok')::boolean
  and (public.plan_attendance_set('7c000000-0000-4000-8000-000000000002','22222222-2222-2222-2222-2222222ab002','present')->>'ok')::boolean);
select public.plan_attendance_set('7c000000-0000-4000-8000-000000000003','22222222-2222-2222-2222-2222222ab002','present');
select public.plan_attendance_set('7c000000-0000-4000-8000-000000000003','33333333-3333-3333-3333-3333333ab003','excused');
select pg_temp.ok('invalid status refused', public.plan_attendance_set('7c000000-0000-4000-8000-000000000003','22222222-2222-2222-2222-2222222ab002','da')->>'error' = 'invalid');
select pg_temp.ok('outsider target refused', public.plan_attendance_set('7c000000-0000-4000-8000-000000000003','66666666-6666-6666-6666-6666666ab006','present')->>'error' = 'invalid');
select pg_temp.ok('cancelled plan refused', public.plan_attendance_set('7c000000-0000-4000-8000-000000000005','22222222-2222-2222-2222-2222222ab002','present')->>'error' = 'closed');
select pg_temp.ok('draft plan refused', public.plan_attendance_set('7c000000-0000-4000-8000-000000000006','22222222-2222-2222-2222-2222222ab002','present')->>'error' = 'closed');

insert into qa_json select 'l3', public.plan_attendance_list('7c000000-0000-4000-8000-000000000003');
select pg_temp.ok('lead sees members only (not herself), term 3 of 4',
  (select (v->>'can_edit')::boolean and (v->'plan'->>'index')::int = 3 and (v->'plan'->>'total')::int = 4
     and jsonb_array_length(v->'people') = 2 from qa_json where k='l3'));
select pg_temp.ok('max 3 of 3 so far, nina excused with response no',
  (select bool_and(case p->>'name'
     when 'Max' then p->>'status' = 'present' and (p->>'present_so_far')::int = 3 and (p->>'held_so_far')::int = 3
     when 'Nina' then p->>'status' = 'excused' and p->>'response' = 'no' and (p->>'present_so_far')::int = 0
     else false end) from qa_json, jsonb_array_elements(v->'people') p where k='l3'));

-- Trainerin (ohne Leitung) in Gruppe B darf abhaken; Mitglied nicht.
select pg_temp.ok('trainer can mark in group B',
  (public.plan_attendance_set('7c000000-0000-4000-8000-000000000007','22222222-2222-2222-2222-2222222ab002','present')->>'ok')::boolean);
select pg_temp.as_user('22222222-2222-2222-2222-2222222ab002');
select pg_temp.ok('member cannot mark', public.plan_attendance_set('7c000000-0000-4000-8000-000000000003','33333333-3333-3333-3333-3333333ab003','present')->>'error' = 'no_access');
insert into qa_json select 'm3', public.plan_attendance_list('7c000000-0000-4000-8000-000000000003');
select pg_temp.ok('member sees only own row',
  (select not (v->>'can_edit')::boolean and jsonb_array_length(v->'people') = 1 and v->'people'->0->>'name' = 'Max'
   from qa_json where k='m3'));
select pg_temp.ok('member cannot see draft', public.plan_attendance_list('7c000000-0000-4000-8000-000000000006') is null);
select pg_temp.as_user('66666666-6666-6666-6666-6666666ab006');
select pg_temp.ok('outsider sees nothing', public.plan_attendance_list('7c000000-0000-4000-8000-000000000003') is null);

-- Kursbestätigung
select pg_temp.as_user('22222222-2222-2222-2222-2222222ab002');
insert into qa_json select 'conf', public.course_confirmation('9c000000-0000-0000-0000-00000000ab0a');
select pg_temp.ok('own confirmation: 3 of 3 held, 4 total, 3 dates, issuer',
  (select (v->>'present')::int = 3 and (v->>'held')::int = 3 and (v->>'total')::int = 4
     and jsonb_array_length(v->'dates') = 3 and v->>'name' = 'Max' and v->>'issued_by' = 'Lea Test' from qa_json where k='conf'));
select pg_temp.ok('member cannot get confirmation of another',
  public.course_confirmation('9c000000-0000-0000-0000-00000000ab0a', '33333333-3333-3333-3333-3333333ab003') is null);
select pg_temp.as_user('11111111-1111-1111-1111-1111111ab001');
select pg_temp.ok('lead gets confirmation of nina (0 present)',
  (public.course_confirmation('9c000000-0000-0000-0000-00000000ab0a', '33333333-3333-3333-3333-3333333ab003')->>'present')::int = 0);
select pg_temp.as_user('66666666-6666-6666-6666-6666666ab006');
select pg_temp.ok('outsider no confirmation', public.course_confirmation('9c000000-0000-0000-0000-00000000ab0a') is null);
reset role;
select pg_temp.ok('attendance table closed for clients', not has_table_privilege('authenticated','public.training_plan_attendance','SELECT'));

select 'PLAN_ATTENDANCE|PASS|assertions=' || count(*) from qa_assertions;
rollback;
