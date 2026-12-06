-- LOCAL ONLY: local Docker/Unix socket. All fixtures roll back.
-- Verifies 20261215120000_trainer_announcements.sql (Trainer Hub: Mitteilungen an Gruppen).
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
 if condition is distinct from true then raise exception 'TRAINER ANNOUNCE FAIL: %',label; end if;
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

-- Bestehende Nachricht vor der Mitteilung (Altbestand bleibt 'text').
set local role authenticated;
select pg_temp.as_user('22222222-2222-2222-2222-2222222ab002');
insert into qa_ids select 'old', (public.group_chat_send('9c000000-0000-0000-0000-00000000ab0a','Bringt jemand die Leine?')->'message'->>'id')::uuid;
reset role;
select pg_temp.ok('plain message keeps kind text without title',
  (select kind = 'text' and title is null and pinned_until is null from public.group_chat_messages where id = (select v from qa_ids where k='old')));
delete from public.group_notify_outbox;
set local role authenticated;

-- Hub-Liste
select pg_temp.as_user('11111111-1111-1111-1111-1111111ab001');
insert into qa_json select 'hub', public.trainer_hub_groups();
select pg_temp.ok('hub lists 3 groups for lea (lead, trainer, ended)', jsonb_array_length((select v from qa_json where k='hub')) = 3);
select pg_temp.ok('hub roles and counts',
  (select bool_and(case e->>'group_id'
     when '9c000000-0000-0000-0000-00000000ab0a' then e->>'my_role' = 'owner' and (e->>'member_count')::int = 3 and (e->>'can_announce')::boolean and (e->>'unread')::int = 1
     when '9c000000-0000-0000-0000-00000000ab0b' then e->>'my_role' = 'trainer' and (e->>'can_announce')::boolean
     when '9c000000-0000-0000-0000-00000000ab0c' then e->>'my_role' = 'owner' and not (e->>'open')::boolean and not (e->>'can_announce')::boolean
     else false end) from jsonb_array_elements((select v from qa_json where k='hub')) e));
select pg_temp.ok('member ids without self',
  (select e->'member_ids' = '["22222222-2222-2222-2222-2222222ab002","33333333-3333-3333-3333-3333333ab003"]'::jsonb
   from jsonb_array_elements((select v from qa_json where k='hub')) e where e->>'group_id' = '9c000000-0000-0000-0000-00000000ab0a'));
select pg_temp.ok('ended group listed last', (select v->2->>'group_id' from qa_json where k='hub') = '9c000000-0000-0000-0000-00000000ab0c');
select pg_temp.as_user('22222222-2222-2222-2222-2222222ab002');
select pg_temp.ok('plain member has no hub groups', jsonb_array_length(public.trainer_hub_groups()) = 0);
select pg_temp.ok('plain member cannot announce in list', not (public.group_chat_list('9c000000-0000-0000-0000-00000000ab0a')->>'can_announce')::boolean);

-- Ungültige Aufträge
select pg_temp.as_user('11111111-1111-1111-1111-1111111ab001');
select pg_temp.ok('empty title refused', public.group_announce(array['9c000000-0000-0000-0000-00000000ab0a']::uuid[], ' ', 'x')->>'error' = 'invalid');
select pg_temp.ok('no groups refused', public.group_announce('{}'::uuid[], 'T', 'x')->>'error' = 'invalid');
select pg_temp.ok('pin in the past refused', public.group_announce(array['9c000000-0000-0000-0000-00000000ab0a']::uuid[], 'T', 'x', now() - interval '1 hour')->>'error' = 'invalid');
select pg_temp.ok('pin over 31 days refused', public.group_announce(array['9c000000-0000-0000-0000-00000000ab0a']::uuid[], 'T', 'x', now() + interval '40 days')->>'error' = 'invalid');
select pg_temp.as_user('22222222-2222-2222-2222-2222222ab002');
select pg_temp.ok('member cannot announce', public.group_announce(array['9c000000-0000-0000-0000-00000000ab0a']::uuid[], 'T', 'x')->>'error' = 'no_access');
select pg_temp.as_user('66666666-6666-6666-6666-6666666ab006');
select pg_temp.ok('outsider cannot announce', public.group_announce(array['9c000000-0000-0000-0000-00000000ab0a']::uuid[], 'T', 'x')->>'error' = 'no_access');

-- Lea sendet an A (Leitung), B (Trainerin), C (beendet), Fremdgruppe (zufällige ID). Doppelte ID zählt einmal.
select pg_temp.as_user('11111111-1111-1111-1111-1111111ab001');
insert into qa_json select 'send', public.group_announce(
  array['9c000000-0000-0000-0000-00000000ab0a','9c000000-0000-0000-0000-00000000ab0b','9c000000-0000-0000-0000-00000000ab0c',
        '9c000000-0000-0000-0000-00000000ab0a','9c000000-0000-0000-0000-0000000fffff']::uuid[],
  '  Platz am Samstag gesperrt ', ' Wir trainieren am Waldparkplatz. ', now() + interval '3 days');
select pg_temp.ok('sent to 2 groups', jsonb_array_length((select v->'sent' from qa_json where k='send')) = 2);
select pg_temp.ok('skipped ended and unknown',
  (select array_agg(e->>'reason' order by e->>'reason') from jsonb_array_elements((select v->'skipped' from qa_json where k='send')) e)
   = array['closed','no_access']);
reset role;
select pg_temp.ok('stored as announcement with shared broadcast and count 2, trimmed',
  (select count(*) = 2 and count(distinct broadcast_id) = 1 and bool_and(kind = 'announcement' and broadcast_count = 2
     and title = 'Platz am Samstag gesperrt' and body = 'Wir trainieren am Waldparkplatz.' and pinned_until > now())
   from public.group_chat_messages where kind = 'announcement'));
select pg_temp.ok('sender name per group (display name in B)',
  (select sender_name = 'Lea T.' from public.group_chat_messages where kind = 'announcement' and group_id = '9c000000-0000-0000-0000-00000000ab0b'));
select pg_temp.ok('announcement push not throttled, own kind, not for nina (off), not for sender',
  (select array_agg(user_id::text || ':' || group_id order by user_id::text, group_id)
   from (select user_id, data->>'groupId' group_id from public.group_notify_outbox where kind = 'group_announcement') x)
   = array['22222222-2222-2222-2222-2222222ab002:9c000000-0000-0000-0000-00000000ab0a',
           '22222222-2222-2222-2222-2222222ab002:9c000000-0000-0000-0000-00000000ab0b',
           '44444444-4444-4444-4444-4444444ab004:9c000000-0000-0000-0000-00000000ab0b']);
select pg_temp.ok('push title localized and uses title text',
  (select bool_and((user_id = '22222222-2222-2222-2222-2222222ab002' and title like 'Annonce · %' and body in ('Lea: Platz am Samstag gesperrt','Lea T.: Platz am Samstag gesperrt'))
                or (user_id = '44444444-4444-4444-4444-4444444ab004' and title = 'Mitteilung · Fährte Bern' and body = 'Lea T.: Platz am Samstag gesperrt'))
   from public.group_notify_outbox where kind = 'group_announcement'));
set local role authenticated;

-- Max sieht die Mitteilung angeheftet, ohne Gelesen-Zahlen.
select pg_temp.as_user('22222222-2222-2222-2222-2222222ab002');
insert into qa_json select 'maxlist', public.group_chat_list('9c000000-0000-0000-0000-00000000ab0a');
select pg_temp.ok('member sees one pinned announcement',
  (select jsonb_array_length(v->'pinned') = 1 and v->'pinned'->0->>'kind' = 'announcement'
     and v->'pinned'->0->>'title' = 'Platz am Samstag gesperrt' and (v->'pinned'->0->>'broadcast_count')::int = 2 from qa_json where k='maxlist'));
select pg_temp.ok('member gets no read counts', (select not (v->'pinned'->0 ? 'read_count') from qa_json where k='maxlist'));
select pg_temp.ok('old message still listed as text', (select bool_or(m->>'kind' = 'text' and m->>'body' = 'Bringt jemand die Leine?')
  from jsonb_array_elements((select v->'messages' from qa_json where k='maxlist')) m));
select public.group_chat_mark_read('9c000000-0000-0000-0000-00000000ab0a');
select pg_temp.ok('member cannot unpin', public.group_chat_unpin((select (v->'pinned'->0->>'id')::uuid from qa_json where k='maxlist')) = false);

-- Lea sieht Gelesen 1 von 2 (Max gelesen, Nina nicht).
select pg_temp.as_user('11111111-1111-1111-1111-1111111ab001');
select pg_temp.ok('sender sees read 1 of 2',
  (select (p->>'read_count')::int = 1 and (p->>'reader_total')::int = 2
   from (select public.group_chat_list('9c000000-0000-0000-0000-00000000ab0a')->'pinned'->0 p) x));
-- Otto (Leitung B) sieht Zahlen in B, darf lösen.
select pg_temp.as_user('44444444-4444-4444-4444-4444444ab004');
insert into qa_json select 'ottolist', public.group_chat_list('9c000000-0000-0000-0000-00000000ab0b');
select pg_temp.ok('leader of B sees counts', (select v->'pinned'->0 ? 'read_count' from qa_json where k='ottolist'));
select pg_temp.ok('leader of B unpins', public.group_chat_unpin((select (v->'pinned'->0->>'id')::uuid from qa_json where k='ottolist')));
select pg_temp.ok('unpinned no longer in pinned but still in messages',
  (select jsonb_array_length(x->'pinned') = 0 and exists (select 1 from jsonb_array_elements(x->'messages') m where m->>'kind' = 'announcement')
   from (select public.group_chat_list('9c000000-0000-0000-0000-00000000ab0b') x) y));
select pg_temp.ok('trainer flag shown on sender',
  (select bool_or((m->>'sender_is_trainer')::boolean) from jsonb_array_elements(public.group_chat_list('9c000000-0000-0000-0000-00000000ab0b')->'messages') m));

-- Zurückziehen: Mitteilung nicht mehr angeheftet sichtbar, Text weg.
select pg_temp.as_user('11111111-1111-1111-1111-1111111ab001');
select pg_temp.ok('sender withdraws announcement',
  public.group_chat_withdraw((select (v->'pinned'->0->>'id')::uuid from qa_json where k='maxlist')));
select pg_temp.ok('withdrawn not pinned anymore', jsonb_array_length(public.group_chat_list('9c000000-0000-0000-0000-00000000ab0a')->'pinned') = 0);
select pg_temp.ok('withdrawn has no title', (select bool_and(m->>'title' is null) from jsonb_array_elements(public.group_chat_list('9c000000-0000-0000-0000-00000000ab0a')->'messages') m
  where m->>'kind' = 'announcement'));

-- Ausgetretene Trainerin verliert das Recht.
reset role;
update public.training_private_members set left_at = now() where group_id = '9c000000-0000-0000-0000-00000000ab0b' and user_id = '11111111-1111-1111-1111-1111111ab001';
set local role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-1111111ab001');
select pg_temp.ok('left trainer cannot announce', public.group_announce(array['9c000000-0000-0000-0000-00000000ab0b']::uuid[], 'T', 'x')->>'error' = 'no_access');
select pg_temp.ok('left trainer not in hub', jsonb_array_length(public.trainer_hub_groups()) = 2);

-- Bremse: 10 Aufträge pro Stunde.
select public.group_announce(array['9c000000-0000-0000-0000-00000000ab0a']::uuid[], 'T'||i, 'x') from generate_series(1,9) i;
select pg_temp.ok('11th announcement within an hour is rate limited',
  public.group_announce(array['9c000000-0000-0000-0000-00000000ab0a']::uuid[], 'zu viel', 'x')->>'error' = 'rate_limited');

-- Normale Chatnachricht: Push-Bremse unverändert.
reset role;
delete from public.group_notify_outbox;
set local role authenticated;
select pg_temp.as_user('22222222-2222-2222-2222-2222222ab002');
select public.group_chat_send('9c000000-0000-0000-0000-00000000ab0a','eins');
select public.group_chat_send('9c000000-0000-0000-0000-00000000ab0a','zwei');
reset role;
select pg_temp.ok('plain chat push still throttled to one', (select count(*) = 1 from public.group_notify_outbox where kind = 'group_chat'));

select 'TRAINER_ANNOUNCE|PASS|assertions=' || count(*) from qa_assertions;
rollback;
