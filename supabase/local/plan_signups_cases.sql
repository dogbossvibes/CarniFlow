-- LOCAL ONLY: local Docker/Unix socket. All fixtures roll back.
-- Verifies 20261218120000_plan_signups.sql (Termine ausgeben, Anmeldung, Meine Trainings).
\set ON_ERROR_STOP on
begin;
do $$ begin if inet_server_addr() is not null then raise exception 'Local Unix socket required'; end if; end $$;
create temporary table qa_assertions(label text);
grant all on qa_assertions to authenticated, anon;
create temporary table qa_json(k text primary key, v jsonb);
grant all on qa_json to authenticated;
create function pg_temp.ok(label text, condition boolean) returns void language plpgsql as $$
begin
 if condition is distinct from true then raise exception 'PLAN_SIGNUPS FAIL: %',label; end if;
 insert into qa_assertions values(label);
end $$;
create function pg_temp.as_user(p uuid) returns void language sql as $$
 select set_config('request.jwt.claim.sub', p::text, true), set_config('request.jwt.claims', json_build_object('sub',p,'role','authenticated')::text, true);
$$;
create function pg_temp.keep(k text, v jsonb) returns jsonb language sql as $$
 insert into qa_json values(k, v) on conflict (k) do update set v = excluded.v returning v $$;
create or replace function public.subscription_verified_initiator_v1() returns boolean language sql stable as $$
 select coalesce(current_setting('qa.active', true), 'off') = 'on' $$;
grant execute on function public.subscription_verified_initiator_v1() to authenticated;

-- SANDRA leitet A (Junghunde) und B (Welpen). TOM ist Trainer in A (keine Leitung).
-- MAX in A und B, NINA in A (Mitteilungen «Trainingstage» aus), EVA in B, ZOE fremd, LEO hat A verlassen.
insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,is_sso_user,is_anonymous)
select u, 'authenticated','authenticated', 'ps-'||n||'@local.test', now(),'{}','{}',now(),now(),false,false
from (values
 ('11111111-1111-1111-1111-1111111ac001'::uuid,'sandra'),('22222222-2222-2222-2222-2222222ac002','max'),
 ('33333333-3333-3333-3333-3333333ac003','nina'),('44444444-4444-4444-4444-4444444ac004','tom'),
 ('55555555-5555-5555-5555-5555555ac005','eva'),('66666666-6666-6666-6666-6666666ac006','zoe'),
 ('77777777-7777-7777-7777-7777777ac007','leo')) t(u,n);
insert into public.profiles(id,full_name,username,role,push_token,locale) values
 ('11111111-1111-1111-1111-1111111ac001','Sandra Test','pssandra','user','tok-s','de-CH'),
 ('22222222-2222-2222-2222-2222222ac002','Max Test','psmax','user','tok-max','fr-CH'),
 ('33333333-3333-3333-3333-3333333ac003','Nina Test','psnina','user','tok-nina','de-CH'),
 ('44444444-4444-4444-4444-4444444ac004','Tom Test','pstom','user','tok-tom','de-CH'),
 ('55555555-5555-5555-5555-5555555ac005','Eva Test','pseva','user','tok-eva','de-CH'),
 ('66666666-6666-6666-6666-6666666ac006','Zoe Test','pszoe','user','tok-z','de-CH'),
 ('77777777-7777-7777-7777-7777777ac007','Leo Test','psleo','user','tok-l','de-CH');
insert into public.group_notify_settings(user_id, plans) values ('33333333-3333-3333-3333-3333333ac003', false)
 on conflict (user_id) do update set plans = false;
insert into public.training_private_groups(id,owner_id,title,create_request,ended_at) values
 ('9d000000-0000-0000-0000-00000000ac0a','11111111-1111-1111-1111-1111111ac001','Junghunde','{}',null),
 ('9d000000-0000-0000-0000-00000000ac0b','11111111-1111-1111-1111-1111111ac001','Welpen','{}',null),
 ('9d000000-0000-0000-0000-00000000ac0c','66666666-6666-6666-6666-6666666ac006','Fremd','{}',null);
insert into public.training_private_members(group_id,user_id,epoch,display_name,role,is_trainer,left_at) values
 ('9d000000-0000-0000-0000-00000000ac0a','11111111-1111-1111-1111-1111111ac001',gen_random_uuid(),'Sandra','member',false,null),
 ('9d000000-0000-0000-0000-00000000ac0a','44444444-4444-4444-4444-4444444ac004',gen_random_uuid(),'Tom','member',true,null),
 ('9d000000-0000-0000-0000-00000000ac0a','22222222-2222-2222-2222-2222222ac002',gen_random_uuid(),'Max','member',false,null),
 ('9d000000-0000-0000-0000-00000000ac0a','33333333-3333-3333-3333-3333333ac003',gen_random_uuid(),'Nina','member',false,null),
 ('9d000000-0000-0000-0000-00000000ac0a','77777777-7777-7777-7777-7777777ac007',gen_random_uuid(),'Leo','member',false,now()),
 ('9d000000-0000-0000-0000-00000000ac0b','11111111-1111-1111-1111-1111111ac001',gen_random_uuid(),'Sandra','member',false,null),
 ('9d000000-0000-0000-0000-00000000ac0b','22222222-2222-2222-2222-2222222ac002',gen_random_uuid(),'Max','member',false,null),
 ('9d000000-0000-0000-0000-00000000ac0b','55555555-5555-5555-5555-5555555ac005',gen_random_uuid(),'Eva','member',false,null),
 ('9d000000-0000-0000-0000-00000000ac0c','66666666-6666-6666-6666-6666666ac006',gen_random_uuid(),'Zoe','member',false,null);
-- Ein älterer Trainingstag ohne Anmeldung bleibt unverändert.
insert into public.training_private_plans(id,group_id,created_by,title,starts_at,status,request) values
 ('7e000000-0000-4000-8000-000000000001','9d000000-0000-0000-0000-00000000ac0a','11111111-1111-1111-1111-1111111ac001','Alt', now() + interval '2 days','published','{}'),
 ('7e000000-0000-4000-8000-000000000002','9d000000-0000-0000-0000-00000000ac0a','11111111-1111-1111-1111-1111111ac001','Entwurf', now() + interval '3 days','draft','{}');
delete from public.group_notify_outbox where user_id in (select id from auth.users where email like 'ps-%@local.test');

select pg_temp.ok('old plan: signup off by default', (select not signup_open and signup_seats is null and batch_id is null
  from public.training_private_plans where id = '7e000000-0000-4000-8000-000000000001'));

set local role authenticated;

-- ── Termine ausgeben ──
select pg_temp.as_user('11111111-1111-1111-1111-1111111ac001');
select set_config('qa.active','off',true);
do $$ begin
  perform public.plan_batch_create(jsonb_build_object('groupIds', jsonb_build_array('9d000000-0000-0000-0000-00000000ac0a'),
    'title','Training','startsAtMs', jsonb_build_array((extract(epoch from now() + interval '5 days') * 1000)::bigint), 'signup', true));
  raise exception 'expected ACTIVE error';
exception when others then
  if sqlerrm <> 'TRACKING_ACTIVE_REQUIRED' then raise; end if;
end $$;
select pg_temp.ok('batch: needs ACTIVE', true);
select set_config('qa.active','on',true);

select pg_temp.ok('batch: invalid (past date)', public.plan_batch_create(jsonb_build_object(
  'groupIds', jsonb_build_array('9d000000-0000-0000-0000-00000000ac0a'), 'title','Training',
  'startsAtMs', jsonb_build_array((extract(epoch from now() - interval '1 day') * 1000)::bigint), 'signup', true)) ->> 'error' = 'invalid');
select pg_temp.ok('batch: invalid (no title)', public.plan_batch_create(jsonb_build_object(
  'groupIds', jsonb_build_array('9d000000-0000-0000-0000-00000000ac0a'), 'title','  ',
  'startsAtMs', jsonb_build_array((extract(epoch from now() + interval '1 day') * 1000)::bigint))) ->> 'error' = 'invalid');
select pg_temp.ok('batch: invalid (garbage group)', public.plan_batch_create(jsonb_build_object(
  'groupIds', jsonb_build_array('nope'), 'title','T',
  'startsAtMs', jsonb_build_array((extract(epoch from now() + interval '1 day') * 1000)::bigint))) ->> 'error' = 'invalid');
select pg_temp.ok('batch: foreign group refused', public.plan_batch_create(jsonb_build_object(
  'groupIds', jsonb_build_array('9d000000-0000-0000-0000-00000000ac0a','9d000000-0000-0000-0000-00000000ac0c'), 'title','T',
  'startsAtMs', jsonb_build_array((extract(epoch from now() + interval '1 day') * 1000)::bigint))) ->> 'error' = 'no_access');
select pg_temp.as_user('44444444-4444-4444-4444-4444444ac004');
select pg_temp.ok('batch: trainer without lead refused', public.plan_batch_create(jsonb_build_object(
  'groupIds', jsonb_build_array('9d000000-0000-0000-0000-00000000ac0a'), 'title','T',
  'startsAtMs', jsonb_build_array((extract(epoch from now() + interval '1 day') * 1000)::bigint))) ->> 'error' = 'no_access');

select pg_temp.as_user('11111111-1111-1111-1111-1111111ac001');
select pg_temp.keep('batch', public.plan_batch_create(jsonb_build_object(
  'groupIds', jsonb_build_array('9d000000-0000-0000-0000-00000000ac0a','9d000000-0000-0000-0000-00000000ac0b'),
  'title','Januar-Training', 'meetingPoint','Hundeplatz',
  'startsAtMs', jsonb_build_array((extract(epoch from now() + interval '5 days') * 1000)::bigint,
                                  (extract(epoch from now() + interval '12 days') * 1000)::bigint),
  'durationMinutes', 90, 'signup', true, 'seats', 1, 'closeMinutes', 1440, 'reminderMinutes', 1440)));
select pg_temp.ok('batch: 4 plans (2 groups x 2 dates)', (select (v ->> 'plans')::int = 4 from qa_json where k = 'batch'));
select pg_temp.ok('batch: notified max, eva (not nina: off, not tom: trainer, not leo: left)',
  (select (v ->> 'notified')::int = 3 from qa_json where k = 'batch'));

reset role;
select pg_temp.ok('batch: plans published with signup fields', (select count(*) = 4 and bool_and(status = 'published' and signup_open
   and signup_seats = 1 and signup_close_minutes = 1440 and duration_minutes = 90 and reminder_minutes = 1440 and meeting_point = 'Hundeplatz')
  from public.training_private_plans where batch_id = (select (v ->> 'batch_id')::uuid from qa_json where k = 'batch')));
select pg_temp.ok('batch: one push per person (max once for both groups)', (select count(*) = 1 from public.group_notify_outbox
  where user_id = '22222222-2222-2222-2222-2222222ac002' and kind = 'plan_batch'));
select pg_temp.ok('batch: push in French for max, 4 dates', (select body like 'Sandra · 4 date(s)%Inscris-toi%' from public.group_notify_outbox
  where user_id = '22222222-2222-2222-2222-2222222ac002' and kind = 'plan_batch'));
select pg_temp.ok('batch: push data has batch', (select (data ->> 'batch')::uuid = (select (v ->> 'batch_id')::uuid from qa_json where k = 'batch')
  and data ->> 'type' = 'group' from public.group_notify_outbox where user_id = '55555555-5555-5555-5555-5555555ac005' and kind = 'plan_batch'));
select pg_temp.ok('batch: nobody else notified', (select count(*) = 0 from public.group_notify_outbox
  where kind = 'plan_batch' and user_id in ('33333333-3333-3333-3333-3333333ac003','44444444-4444-4444-4444-4444444ac004',
    '77777777-7777-7777-7777-7777777ac007','11111111-1111-1111-1111-1111111ac001')));
insert into qa_json select 'pA1', to_jsonb(id) from public.training_private_plans
  where group_id = '9d000000-0000-0000-0000-00000000ac0a' and title = 'Januar-Training' order by starts_at limit 1;
insert into qa_json select 'pA2', to_jsonb(id) from public.training_private_plans
  where group_id = '9d000000-0000-0000-0000-00000000ac0a' and title = 'Januar-Training' order by starts_at desc limit 1;
insert into qa_json select 'pB1', to_jsonb(id) from public.training_private_plans
  where group_id = '9d000000-0000-0000-0000-00000000ac0b' and title = 'Januar-Training' order by starts_at limit 1;
set local role authenticated;

-- ── Anmelden ──
select pg_temp.as_user('22222222-2222-2222-2222-2222222ac002');
select pg_temp.ok('max joins A1: in', public.plan_signup_set((select (v #>> '{}')::uuid from qa_json where k = 'pA1'), true) ->> 'status' = 'in');
select pg_temp.ok('max joins again: still in', public.plan_signup_set((select (v #>> '{}')::uuid from qa_json where k = 'pA1'), true) ->> 'status' = 'in');
select pg_temp.as_user('33333333-3333-3333-3333-3333333ac003');
select pg_temp.ok('nina joins A1 (1 seat): wait', public.plan_signup_set((select (v #>> '{}')::uuid from qa_json where k = 'pA1'), true) ->> 'status' = 'wait');
select pg_temp.keep('ninaA1', public.plan_signup_get((select (v #>> '{}')::uuid from qa_json where k = 'pA1')));
select pg_temp.ok('nina sees counts, wait pos 1, no names', (select v ->> 'my_status' = 'wait' and (v ->> 'my_wait_pos')::int = 1
  and (v ->> 'in_count')::int = 1 and (v ->> 'wait_count')::int = 1 and v -> 'people' = 'null'::jsonb and (v ->> 'seats')::int = 1
  and not (v ->> 'is_lead')::boolean from qa_json where k = 'ninaA1'));
select pg_temp.as_user('44444444-4444-4444-4444-4444444ac004');
select pg_temp.ok('trainer cannot sign up', public.plan_signup_set((select (v #>> '{}')::uuid from qa_json where k = 'pA1'), true) ->> 'error' = 'invalid');
select pg_temp.keep('tomA1', public.plan_signup_get((select (v #>> '{}')::uuid from qa_json where k = 'pA1')));
select pg_temp.ok('trainer sees names in order', (select v ->> 'is_lead' = 'true' and jsonb_array_length(v -> 'people') = 2
  and v -> 'people' -> 0 ->> 'name' = 'Max' and v -> 'people' -> 0 ->> 'status' = 'in' and v -> 'people' -> 1 ->> 'status' = 'wait'
  from qa_json where k = 'tomA1'));
select pg_temp.as_user('66666666-6666-6666-6666-6666666ac006');
select pg_temp.ok('stranger: no access', public.plan_signup_set((select (v #>> '{}')::uuid from qa_json where k = 'pA1'), true) ->> 'error' = 'no_access');
select pg_temp.ok('stranger: get null', public.plan_signup_get((select (v #>> '{}')::uuid from qa_json where k = 'pA1')) is null);
select pg_temp.as_user('77777777-7777-7777-7777-7777777ac007');
select pg_temp.ok('left member: no access', public.plan_signup_set((select (v #>> '{}')::uuid from qa_json where k = 'pA1'), true) ->> 'error' = 'no_access');
select pg_temp.as_user('22222222-2222-2222-2222-2222222ac002');
select pg_temp.ok('old plan without signup: invalid', public.plan_signup_set('7e000000-0000-4000-8000-000000000001', true) ->> 'error' = 'invalid');
select pg_temp.ok('draft: no access', public.plan_signup_set('7e000000-0000-4000-8000-000000000002', true) ->> 'error' = 'no_access');

-- Abmelden → Nina rückt nach (mit Push trotz Schalter aus? nein: Schalter aus = keine Push).
select pg_temp.ok('max leaves A1: out', public.plan_signup_set((select (v #>> '{}')::uuid from qa_json where k = 'pA1'), false) ->> 'status' = 'out');
reset role;
select pg_temp.ok('nina moved up', (select status = 'in' from public.training_plan_signups
  where plan_id = (select (v #>> '{}')::uuid from qa_json where k = 'pA1') and user_id = '33333333-3333-3333-3333-3333333ac003'));
select pg_temp.ok('no push for nina (switch off)', (select count(*) = 0 from public.group_notify_outbox
  where user_id = '33333333-3333-3333-3333-3333333ac003'));
select pg_temp.ok('max row kept as out (nothing deleted)', (select status = 'out' from public.training_plan_signups
  where plan_id = (select (v #>> '{}')::uuid from qa_json where k = 'pA1') and user_id = '22222222-2222-2222-2222-2222222ac002'));
set local role authenticated;

-- Max wieder an → Warteliste; Nina ab → Max rückt nach und bekommt Push (französisch).
select pg_temp.as_user('22222222-2222-2222-2222-2222222ac002');
select pg_temp.ok('max rejoins full A1: wait', public.plan_signup_set((select (v #>> '{}')::uuid from qa_json where k = 'pA1'), true) ->> 'status' = 'wait');
select pg_temp.as_user('33333333-3333-3333-3333-3333333ac003');
select pg_temp.ok('nina leaves', public.plan_signup_set((select (v #>> '{}')::uuid from qa_json where k = 'pA1'), false) ->> 'status' = 'out');
reset role;
select pg_temp.ok('max moved up with push', (select count(*) = 1 from public.group_notify_outbox
  where user_id = '22222222-2222-2222-2222-2222222ac002' and kind = 'plan_signup' and title like '%place%'
    and data ->> 'planId' = (select v #>> '{}' from qa_json where k = 'pA1')));
select pg_temp.ok('push waits for quiet hours when needed', (select bool_and(send_after is null or send_after > now())
  from public.group_notify_outbox where kind in ('plan_signup','plan_batch')));
set local role authenticated;

-- Alle freien Termine
select pg_temp.as_user('55555555-5555-5555-5555-5555555ac005');
select pg_temp.ok('eva joins all free in batch (only group B: 2)', public.plan_signup_batch_join(
  (select (v ->> 'batch_id')::uuid from qa_json where k = 'batch')) ->> 'joined' = '2');
select pg_temp.as_user('22222222-2222-2222-2222-2222222ac002');
select pg_temp.ok('max joins all free: A2 only (A1 already, B full)', public.plan_signup_batch_join(
  (select (v ->> 'batch_id')::uuid from qa_json where k = 'batch')) ->> 'joined' = '1');
reset role;
select pg_temp.ok('max not on B waitlist from batch join', (select count(*) = 0 from public.training_plan_signups s
  join public.training_private_plans p on p.id = s.plan_id where s.user_id = '22222222-2222-2222-2222-2222222ac002'
    and p.group_id = '9d000000-0000-0000-0000-00000000ac0b'));

-- Anmeldeschluss: A1 schliesst 24 h vorher. Beginn auf in 10 h verschieben.
update public.training_private_plans set starts_at = now() + interval '10 hours'
  where id = (select (v #>> '{}')::uuid from qa_json where k = 'pA1');
set local role authenticated;
select pg_temp.as_user('33333333-3333-3333-3333-3333333ac003');
select pg_temp.ok('after close: join refused', public.plan_signup_set((select (v #>> '{}')::uuid from qa_json where k = 'pA1'), true) ->> 'error' = 'closed');
select pg_temp.as_user('22222222-2222-2222-2222-2222222ac002');
select pg_temp.ok('after close: leaving still possible', public.plan_signup_set((select (v #>> '{}')::uuid from qa_json where k = 'pA1'), false) ->> 'status' = 'out');

-- ── Meine Trainings ──
select pg_temp.keep('maxlist', public.my_trainings());
select pg_temp.ok('max: plans from both groups, no draft', (select jsonb_array_length(v -> 'plans') = 5
  and not exists (select 1 from jsonb_array_elements(v -> 'plans') x where x ->> 'title' = 'Entwurf') from qa_json where k = 'maxlist'));
select pg_temp.ok('max: sorted by start', (select (v -> 'plans' -> 0 ->> 'starts_at')::timestamptz <= (v -> 'plans' -> 1 ->> 'starts_at')::timestamptz
  from qa_json where k = 'maxlist'));
select pg_temp.ok('max: A2 shows in', (select x -> 'signup' ->> 'my_status' = 'in' and x ->> 'group_title' = 'Junghunde'
  from qa_json, jsonb_array_elements(v -> 'plans') x where k = 'maxlist' and x ->> 'plan_id' = (select v #>> '{}' from qa_json where k = 'pA2')));
select pg_temp.ok('max: A1 closed', (select (x -> 'signup' ->> 'closed')::boolean
  from qa_json, jsonb_array_elements(v -> 'plans') x where k = 'maxlist' and x ->> 'plan_id' = (select v #>> '{}' from qa_json where k = 'pA1')));
select pg_temp.as_user('66666666-6666-6666-6666-6666666ac006');
select pg_temp.ok('stranger sees nothing of these groups', (select jsonb_array_length(public.my_trainings() -> 'plans') = 0));

-- ── Erinnerung nur an Angemeldete ──
reset role;
update public.training_private_plans set starts_at = now() + interval '20 hours'
  where id = (select (v #>> '{}')::uuid from qa_json where k = 'pB1');
update public.training_private_plans set reminder_minutes = null where id = (select (v #>> '{}')::uuid from qa_json where k = 'pA1');
delete from public.group_notify_outbox where kind = 'plan_reminder';
select public.plan_reminders_run();
select pg_temp.ok('reminder for B1: only eva (signed up), not max', (select count(*) = 1 and bool_and(user_id = '55555555-5555-5555-5555-5555555ac005')
  from public.group_notify_outbox where kind = 'plan_reminder'
    and data ->> 'planId' = (select v #>> '{}' from qa_json where k = 'pB1')));

-- ── Rechte ──
select pg_temp.ok('no direct table access', not has_table_privilege('authenticated', 'public.training_plan_signups', 'select'));
select pg_temp.ok('helpers not callable', not has_function_privilege('authenticated', 'public.plan_signup_move_up(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.plan_signup_push(uuid,text,text,text,jsonb)', 'execute'));
select pg_temp.ok('anon cannot call', not has_function_privilege('anon', 'public.my_trainings()', 'execute'));

select count(*) || ' PASS' from qa_assertions;
rollback;
