-- LOCAL ONLY: local Docker/Unix socket. All fixtures roll back.
-- Verifies 20261215140000_trainer_cancel_polls.sql (Training fällt aus, Mini-Umfrage).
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
 if condition is distinct from true then raise exception 'TRAINER CANCEL POLL FAIL: %',label; end if;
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
insert into public.group_notify_settings(user_id) values ('33333333-3333-3333-3333-3333333ab003');
update public.group_notify_settings set group_chat = false where user_id = '33333333-3333-3333-3333-3333333ab003';

-- ── Mini-Umfrage ────────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-1111111ab001');
select pg_temp.ok('poll needs 2 options', public.group_poll_create(array['9c000000-0000-0000-0000-00000000ab0a']::uuid[], 'Frage?', array['nur eins'])->>'error' = 'invalid');
select pg_temp.ok('poll refuses duplicate options', public.group_poll_create(array['9c000000-0000-0000-0000-00000000ab0a']::uuid[], 'Frage?', array['Ja','ja'])->>'error' = 'invalid');
select pg_temp.ok('poll refuses 6 options', public.group_poll_create(array['9c000000-0000-0000-0000-00000000ab0a']::uuid[], 'F', array['1','2','3','4','5','6'])->>'error' = 'invalid');
select pg_temp.ok('poll refuses empty question', public.group_poll_create(array['9c000000-0000-0000-0000-00000000ab0a']::uuid[], ' ', array['a','b'])->>'error' = 'invalid');
select pg_temp.ok('poll refuses past end', public.group_poll_create(array['9c000000-0000-0000-0000-00000000ab0a']::uuid[], 'F', array['a','b'], true, now() - interval '1 minute')->>'error' = 'invalid');
select pg_temp.as_user('22222222-2222-2222-2222-2222222ab002');
select pg_temp.ok('member cannot create poll', public.group_poll_create(array['9c000000-0000-0000-0000-00000000ab0a']::uuid[], 'F', array['a','b'])->>'error' = 'no_access');

select pg_temp.as_user('11111111-1111-1111-1111-1111111ab001');
insert into qa_json select 'poll', public.group_poll_create(
  array['9c000000-0000-0000-0000-00000000ab0a','9c000000-0000-0000-0000-00000000ab0b','9c000000-0000-0000-0000-00000000ab0c']::uuid[],
  'Welches Thema am Theorieabend?', array['Futter',' Erste Hilfe ','', 'Stress'], false, now() + interval '3 days');
select pg_temp.ok('poll sent to 2 open groups, ended skipped',
  (select jsonb_array_length(v->'sent') = 2 and v->'skipped'->0->>'reason' = 'closed' from qa_json where k='poll'));
insert into qa_ids select 'pa', (e->'message'->>'id')::uuid from jsonb_array_elements((select v->'sent' from qa_json where k='poll')) e
  where e->>'group_id' = '9c000000-0000-0000-0000-00000000ab0a';
insert into qa_ids select 'pb', (e->'message'->>'id')::uuid from jsonb_array_elements((select v->'sent' from qa_json where k='poll')) e
  where e->>'group_id' = '9c000000-0000-0000-0000-00000000ab0b';
select pg_temp.ok('empty option dropped and trimmed',
  (select v->'sent'->0->'message'->'poll'->'options' = '[{"text":"Futter","count":0,"voters":[]},{"text":"Erste Hilfe","count":0,"voters":[]},{"text":"Stress","count":0,"voters":[]}]'::jsonb from qa_json where k='poll'));
select pg_temp.ok('poll counts people across groups once (max, nina, otto)',
  (select (m->'poll'->>'people')::int = 3
   from jsonb_array_elements(public.group_chat_list('9c000000-0000-0000-0000-00000000ab0a')->'messages') m where m->>'kind' = 'poll'));
reset role;
select pg_temp.ok('poll push to max in french as Sondage',
  (select count(*) = 2 and bool_and(title like 'Sondage · %' and body like '%Welches Thema%') from public.group_notify_outbox
   where user_id = '22222222-2222-2222-2222-2222222ab002' and kind = 'group_announcement'));
select pg_temp.ok('no poll push to nina (group chat off) or sender',
  not exists (select 1 from public.group_notify_outbox where user_id in ('33333333-3333-3333-3333-3333333ab003','11111111-1111-1111-1111-1111111ab001')));
select pg_temp.ok('poll tables closed for clients',
  not has_table_privilege('authenticated','public.group_chat_poll_votes','SELECT')
  and not has_table_privilege('authenticated','public.group_chat_polls','SELECT'));
set local role authenticated;

-- Abstimmen: einmal pro Person über alle Gruppen
select pg_temp.as_user('22222222-2222-2222-2222-2222222ab002');
select pg_temp.ok('max votes 2 in A', (public.group_poll_vote((select v from qa_ids where k='pa'), 2)->'poll'->>'my_vote')::int = 2);
insert into qa_json select 'maxb', public.group_poll_vote((select v from qa_ids where k='pb'), 1);
select pg_temp.ok('voting in B replaces the vote (one per person)',
  (select (v->'poll'->>'my_vote')::int = 1 and (v->'poll'->>'votes')::int = 1 from qa_json where k='maxb'));
select pg_temp.ok('invalid option refused', public.group_poll_vote((select v from qa_ids where k='pa'), 9)->>'error' = 'invalid');
select pg_temp.as_user('33333333-3333-3333-3333-3333333ab003');
select public.group_poll_vote((select v from qa_ids where k='pa'), 2);
select pg_temp.as_user('66666666-6666-6666-6666-6666666ab006');
select pg_temp.ok('outsider cannot vote', public.group_poll_vote((select v from qa_ids where k='pa'), 1)->>'error' = 'not_found');

-- Namen nur aus derselben Gruppe
reset role;
insert into qa_json select 'ottob', public.group_chat_message_json(m, '44444444-4444-4444-4444-4444444ab004'::uuid)
  from public.group_chat_messages m where m.id = (select v from qa_ids where k='pb');
select pg_temp.ok('B sees total counts but not nina (group A only) by name',
  (select (v->'poll'->>'votes')::int = 2 and (v->'poll'->'options'->1->>'count')::int = 1
     and v->'poll'->'options'->1->'voters' = '[]'::jsonb and v->'poll'->'options'->0->'voters' = '["Max"]'::jsonb from qa_json where k='ottob'));
set local role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-1111111ab001');
select pg_temp.ok('A shows nina by name for option 2',
  (select m->'poll'->'options'->1->'voters' = '["Nina"]'::jsonb
   from jsonb_array_elements(public.group_chat_list('9c000000-0000-0000-0000-00000000ab0a')->'messages') m where m->>'kind' = 'poll'));

-- Anonyme Umfrage: keine Namen
insert into qa_json select 'anon', public.group_poll_create(array['9c000000-0000-0000-0000-00000000ab0a']::uuid[], 'Anonym?', array['a','b']);
select pg_temp.as_user('22222222-2222-2222-2222-2222222ab002');
select pg_temp.ok('anonymous poll shows count but no names',
  (select (v->'poll'->'options'->0->>'count')::int = 1 and v->'poll'->'options'->0->'voters' = '[]'::jsonb and (v->'poll'->>'anonymous')::boolean
   from (select public.group_poll_vote((select (v->'sent'->0->'message'->>'id')::uuid from qa_json where k='anon'), 1) v) x));

-- Stimme zurücknehmen, beenden
select pg_temp.ok('vote withdrawn', public.group_poll_vote((select v from qa_ids where k='pa'), null)->'poll'->>'my_vote' is null);
select pg_temp.ok('member cannot close poll', not public.group_poll_close((select v from qa_ids where k='pa')));
select pg_temp.as_user('11111111-1111-1111-1111-1111111ab001');
select pg_temp.ok('lead closes poll', public.group_poll_close((select v from qa_ids where k='pa')));
select pg_temp.as_user('22222222-2222-2222-2222-2222222ab002');
select pg_temp.ok('closed poll refuses votes in all groups',
  public.group_poll_vote((select v from qa_ids where k='pb'), 1)->>'error' = 'closed');
select pg_temp.ok('closed poll reports open false',
  (select not (m->'poll'->>'open')::boolean from jsonb_array_elements(public.group_chat_list('9c000000-0000-0000-0000-00000000ab0b')->'messages') m where m->>'kind' = 'poll'));

-- ── Training fällt aus ──────────────────────────────────────────────────────
reset role;
delete from public.group_notify_outbox;
insert into public.training_private_plans(id,group_id,created_by,title,starts_at,status,request) values
 ('7a000000-0000-4000-8000-000000000001','9c000000-0000-0000-0000-00000000ab0a','11111111-1111-1111-1111-1111111ab001','Junghunde Samstag', now() + interval '1 day','published','{}'),
 ('7a000000-0000-4000-8000-000000000002','9c000000-0000-0000-0000-00000000ab0b','44444444-4444-4444-4444-4444444ab004','Fährte Bern Sonntag', now() + interval '2 days','published','{}'),
 ('7a000000-0000-4000-8000-000000000003','9c000000-0000-0000-0000-00000000ab0a','11111111-1111-1111-1111-1111111ab001','Entwurf', now() + interval '3 days','draft','{}'),
 ('7a000000-0000-4000-8000-000000000004','9c000000-0000-0000-0000-00000000ab0a','11111111-1111-1111-1111-1111111ab001','Welpen Mittwoch', now() + interval '4 days','published','{}'),
 ('7a000000-0000-4000-8000-000000000005','9c000000-0000-0000-0000-00000000ab0a','11111111-1111-1111-1111-1111111ab001','Vorbei', now() - interval '3 days','published','{}');
insert into public.training_private_plan_entries(id,plan_id,position,handler_id,handler_response) values
 ('7b000000-0000-4000-8000-000000000001','7a000000-0000-4000-8000-000000000001',1,'22222222-2222-2222-2222-2222222ab002','yes');
set local role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-1111111ab001');
insert into qa_json select 'up', public.trainer_upcoming_trainings();
select pg_temp.ok('upcoming lists only own published future trainings',
  (select jsonb_agg(e->>'title' order by e->>'starts_at') = '["Junghunde Samstag","Welpen Mittwoch"]'::jsonb
   from jsonb_array_elements((select v from qa_json where k='up')) e));
select pg_temp.ok('upcoming shows yes count and group title',
  (select (v->0->>'yes_count')::int = 1 and v->0->>'group_title' = 'Welpen Mittwoch' from qa_json where k='up'));
select pg_temp.as_user('22222222-2222-2222-2222-2222222ab002');
select pg_temp.ok('member sees no trainings to cancel', jsonb_array_length(public.trainer_upcoming_trainings()) = 0);
select pg_temp.ok('member cannot cancel',
  public.trainer_cancel_trainings(array['7a000000-0000-4000-8000-000000000001']::uuid[], 'Training fällt aus', 'Sturm')->>'error' = 'no_access');
select pg_temp.as_user('11111111-1111-1111-1111-1111111ab001');
select pg_temp.ok('cancel needs title', public.trainer_cancel_trainings(array['7a000000-0000-4000-8000-000000000001']::uuid[], '', 'x')->>'error' = 'invalid');
insert into qa_json select 'cancel', public.trainer_cancel_trainings(
  array['7a000000-0000-4000-8000-000000000001','7a000000-0000-4000-8000-000000000002','7a000000-0000-4000-8000-000000000004']::uuid[],
  '🌧️ Training fällt aus', 'Sturmwarnung, wir trainieren nicht.');
select pg_temp.ok('cancelled 2 in 1 group, foreign plan skipped',
  (select (v->>'cancelled')::int = 2 and (v->>'groups')::int = 1 from qa_json where k='cancel'));
reset role;
select pg_temp.ok('plans cancelled, foreign plan untouched',
  (select bool_and(case id when '7a000000-0000-4000-8000-000000000002' then status = 'published' else status = 'cancelled' end)
   from public.training_private_plans where id in ('7a000000-0000-4000-8000-000000000001','7a000000-0000-4000-8000-000000000002','7a000000-0000-4000-8000-000000000004')));
select pg_temp.ok('start list kept (nothing deleted)',
  exists (select 1 from public.training_private_plan_entries where id = '7b000000-0000-4000-8000-000000000001' and handler_response = 'yes' and removed_at is null));
select pg_temp.ok('generic plan_changed push replaced', not exists (select 1 from public.group_notify_outbox where kind = 'plan_changed'));
select pg_temp.ok('announcement push to max',
  exists (select 1 from public.group_notify_outbox where kind = 'group_announcement' and user_id = '22222222-2222-2222-2222-2222222ab002'
          and body like '%Training fällt aus%'));
select pg_temp.ok('chat announcement lists both trainings and stays pinned past the last one',
  (select count(*) = 1 and bool_and(body like 'Sturmwarnung%' and body like '%✕ % · Junghunde Samstag%' and body like '%Welpen Mittwoch%'
     and body not like '%Fährte Bern%' and pinned_until > now() + interval '4 days')
   from public.group_chat_messages where kind = 'announcement' and title = '🌧️ Training fällt aus'));
set local role authenticated;
select pg_temp.ok('cancelling again changes nothing',
  public.trainer_cancel_trainings(array['7a000000-0000-4000-8000-000000000001']::uuid[], 'T', 'x')->>'error' = 'no_access');

-- Normale Absage über die bestehende Planung schickt weiterhin «Trainingstag geändert».
reset role;
update public.training_private_plans set status = 'published' where id = '7a000000-0000-4000-8000-000000000001';
delete from public.group_notify_outbox;
set local role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-1111111ab001');
select public.training_group_plan_v1('cancel', '{"planId":"7a000000-0000-4000-8000-000000000001"}');
reset role;
select pg_temp.ok('existing cancel path still notifies start list', exists (select 1 from public.group_notify_outbox where kind = 'plan_changed'));

select 'TRAINER_CANCEL_POLL|PASS|assertions=' || count(*) from qa_assertions;
rollback;
