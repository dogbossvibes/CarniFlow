-- LOCAL ONLY: local Docker/Unix socket. All fixtures roll back.
-- Verifies 20261206140000_group_chat.sql (Gruppenchat) and
-- 20261207120000_group_chat_deleted_account.sql («Gelöschtes Konto») and
-- 20261207130000_group_chat_inbox.sql (ANYVO Connect).
\set ON_ERROR_STOP on
begin;
do $$ begin if inet_server_addr() is not null then raise exception 'Local Unix socket required'; end if; end $$;
create temporary table qa_assertions(label text);
grant all on qa_assertions to authenticated, anon;
create temporary table qa_ids(k text primary key, v uuid);
grant all on qa_ids to authenticated;
create function pg_temp.ok(label text, condition boolean) returns void language plpgsql as $$
begin
 if condition is distinct from true then raise exception 'GROUP CHAT FAIL: %',label; end if;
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

-- LEA (Leitung), MAX, NINA (Mitglieder), OTTO (organizer), XAVER (ausgetreten), ZOE (fremd).
insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,is_sso_user,is_anonymous)
select u, 'authenticated','authenticated', 'gc-'||n||'@local.test', now(),'{}','{}',now(),now(),false,false
from (values
 ('11111111-1111-1111-1111-1111111c0a01'::uuid,'lea'),('22222222-2222-2222-2222-2222222c0a02','max'),
 ('33333333-3333-3333-3333-3333333c0a03','nina'),('44444444-4444-4444-4444-4444444c0a04','otto'),
 ('55555555-5555-5555-5555-5555555c0a05','xaver'),('66666666-6666-6666-6666-6666666c0a06','zoe')) t(u,n);
insert into public.profiles(id,full_name,username,role,push_token,locale) values
 ('11111111-1111-1111-1111-1111111c0a01','Lea Test','gclea','user','tok-lea','de-CH'),
 ('22222222-2222-2222-2222-2222222c0a02','Max Test','gcmax','user','tok-max','de-CH'),
 ('33333333-3333-3333-3333-3333333c0a03','Nina Test','gcnina','user','tok-nina','fr-CH'),
 ('44444444-4444-4444-4444-4444444c0a04','Otto Test','gcotto','user',null,'de-CH'),
 ('55555555-5555-5555-5555-5555555c0a05','Xaver Test','gcxaver','user','tok-x','de-CH'),
 ('66666666-6666-6666-6666-6666666c0a06','Zoe Test','gczoe','user','tok-z','de-CH');
insert into public.training_private_groups(id,owner_id,title,create_request) values
 ('9b000000-0000-0000-0000-0000000c0a01','11111111-1111-1111-1111-1111111c0a01','KV Chatdorf','{}');
insert into public.training_private_members(group_id,user_id,epoch,display_name,role,left_at) values
 ('9b000000-0000-0000-0000-0000000c0a01','11111111-1111-1111-1111-1111111c0a01',gen_random_uuid(),'Lea','member',null),
 ('9b000000-0000-0000-0000-0000000c0a01','22222222-2222-2222-2222-2222222c0a02',gen_random_uuid(),'Max','member',null),
 ('9b000000-0000-0000-0000-0000000c0a01','33333333-3333-3333-3333-3333333c0a03',gen_random_uuid(),'Nina','member',null),
 ('9b000000-0000-0000-0000-0000000c0a01','44444444-4444-4444-4444-4444444c0a04',gen_random_uuid(),'Otto','organizer',null),
 ('9b000000-0000-0000-0000-0000000c0a01','55555555-5555-5555-5555-5555555c0a05',gen_random_uuid(),'Xaver','member',now());
-- Nina hat Mitteilungen für Gruppenchats aus.
insert into public.group_notify_settings(user_id) values ('33333333-3333-3333-3333-3333333c0a03');
update public.group_notify_settings set group_chat = false where user_id = '33333333-3333-3333-3333-3333333c0a03';

set local role authenticated;

select pg_temp.denied('no direct read of messages', 'select * from public.group_chat_messages');
select pg_temp.denied('no direct insert of messages',
  $q$insert into public.group_chat_messages(group_id,sender_name,body) values ('9b000000-0000-0000-0000-0000000c0a01','x','x')$q$);

-- Fremde und Ausgetretene
select pg_temp.as_user('66666666-6666-6666-6666-6666666c0a06');
select pg_temp.ok('outsider cannot list', public.group_chat_list('9b000000-0000-0000-0000-0000000c0a01') is null);
select pg_temp.ok('outsider cannot send', public.group_chat_send('9b000000-0000-0000-0000-0000000c0a01','hallo')->>'error' = 'no_access');
select pg_temp.as_user('55555555-5555-5555-5555-5555555c0a05');
select pg_temp.ok('left member cannot read', public.group_chat_summary('9b000000-0000-0000-0000-0000000c0a01') is null);

-- Senden
select pg_temp.as_user('22222222-2222-2222-2222-2222222c0a02');
insert into qa_ids select 'max1', (public.group_chat_send('9b000000-0000-0000-0000-0000000c0a01','  Wer legt mir Samstag eine Fährte?  ')->'message'->>'id')::uuid;
select pg_temp.ok('message stored trimmed with member name',
  (select m->>'body' = 'Wer legt mir Samstag eine Fährte?' and m->>'sender_name' = 'Max' and (m->>'mine')::boolean
   from (select public.group_chat_list('9b000000-0000-0000-0000-0000000c0a01')->'messages'->0 m) s));
select pg_temp.ok('empty message refused', public.group_chat_send('9b000000-0000-0000-0000-0000000c0a01','   ')->>'error' = 'invalid');

reset role;
select pg_temp.ok('push for lea (has token), not for sender, not for nina (off), not for otto (no token), not for xaver (left)',
  (select array_agg(user_id order by user_id)::text from public.group_notify_outbox where kind = 'group_chat')
   = array['11111111-1111-1111-1111-1111111c0a01']::uuid[]::text);
select pg_temp.ok('push text has name and group, no place',
  (select title = 'Neue Nachricht · KV Chatdorf' and body like 'Max: Wer legt%' and data->>'chat' = 'true'
   from public.group_notify_outbox where kind = 'group_chat'));
set local role authenticated;

select pg_temp.as_user('22222222-2222-2222-2222-2222222c0a02');
select public.group_chat_send('9b000000-0000-0000-0000-0000000c0a01','Noch was');
reset role;
select pg_temp.ok('push throttled to one per 10 minutes', (select count(*) = 1 from public.group_notify_outbox where kind = 'group_chat'));
set local role authenticated;

-- Lesen, ungelesen
select pg_temp.as_user('33333333-3333-3333-3333-3333333c0a03');
select pg_temp.ok('nina sees 2 unread', (public.group_chat_summary('9b000000-0000-0000-0000-0000000c0a01')->>'unread')::int = 2);
select public.group_chat_mark_read('9b000000-0000-0000-0000-0000000c0a01');
select pg_temp.ok('read resets unread', (public.group_chat_summary('9b000000-0000-0000-0000-0000000c0a01')->>'unread')::int = 0);
select pg_temp.ok('member role is member', public.group_chat_list('9b000000-0000-0000-0000-0000000c0a01')->>'role' = 'member');
select pg_temp.ok('member cannot hide', public.group_chat_hide((select v from qa_ids where k='max1')) = false);
select pg_temp.ok('member cannot withdraw others', public.group_chat_withdraw((select v from qa_ids where k='max1')) = false);

-- Melden
select pg_temp.ok('report group message', public.group_chat_report((select v from qa_ids where k='max1'), 'spam', 'bitte prüfen') = 'ok');
select pg_temp.ok('report stored with group and context',
  (select source = 'group_message' and group_id = '9b000000-0000-0000-0000-0000000c0a01' and jsonb_array_length(context) = 1
   from public.community_reports where reporter_id = auth.uid()));
select pg_temp.as_user('22222222-2222-2222-2222-2222222c0a02');
select pg_temp.ok('own message cannot be reported', public.group_chat_report((select v from qa_ids where k='max1'), 'spam') = 'invalid');
select pg_temp.as_user('66666666-6666-6666-6666-6666666c0a06');
select pg_temp.ok('outsider cannot report', public.group_chat_report((select v from qa_ids where k='max1'), 'spam') = 'not_allowed');

-- Leitung blendet aus (organizer zählt als Leitung)
select pg_temp.as_user('44444444-4444-4444-4444-4444444c0a04');
select pg_temp.ok('organizer is leader', public.group_chat_list('9b000000-0000-0000-0000-0000000c0a01')->>'role' = 'leader');
select pg_temp.ok('leader hides', public.group_chat_hide((select v from qa_ids where k='max1')));
select pg_temp.ok('hidden message has no body for anyone',
  (select bool_and(m->>'body' is null and m->>'state' = 'hidden')
   from jsonb_array_elements(public.group_chat_list('9b000000-0000-0000-0000-0000000c0a01')->'messages') m
   where m->>'id' = (select v from qa_ids where k='max1')::text));
reset role;
select pg_temp.ok('hidden text kept for moderation',
  (select body = 'Wer legt mir Samstag eine Fährte?' from public.group_chat_messages where id = (select v from qa_ids where k='max1')));
set local role authenticated;

-- Zurückziehen
select pg_temp.as_user('22222222-2222-2222-2222-2222222c0a02');
insert into qa_ids select 'max3', (public.group_chat_send('9b000000-0000-0000-0000-0000000c0a01','Tippfehler')->'message'->>'id')::uuid;
select pg_temp.ok('sender withdraws own message', public.group_chat_withdraw((select v from qa_ids where k='max3')));
select pg_temp.ok('withdrawn shows as withdrawn',
  (select m->>'state' = 'withdrawn' and m->>'body' is null
   from jsonb_array_elements(public.group_chat_list('9b000000-0000-0000-0000-0000000c0a01')->'messages') m
   where m->>'id' = (select v from qa_ids where k='max3')::text));

-- Blockierung: Lea blockt Max
reset role;
insert into public.contact_blocks(blocker_id, blocked_id) values ('11111111-1111-1111-1111-1111111c0a01','22222222-2222-2222-2222-2222222c0a02');
delete from public.group_notify_outbox;
set local role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-1111111c0a01');
select pg_temp.ok('blocker does not see blocked member messages',
  (select count(*) = 0 from jsonb_array_elements(public.group_chat_list('9b000000-0000-0000-0000-0000000c0a01')->'messages') m
   where m->>'sender_id' = '22222222-2222-2222-2222-2222222c0a02'));
select public.group_chat_send('9b000000-0000-0000-0000-0000000c0a01','Hallo zusammen');
select pg_temp.as_user('22222222-2222-2222-2222-2222222c0a02');
select pg_temp.ok('blocked member does not see blocker messages',
  (select count(*) = 0 from jsonb_array_elements(public.group_chat_list('9b000000-0000-0000-0000-0000000c0a01')->'messages') m
   where m->>'sender_id' = '11111111-1111-1111-1111-1111111c0a01'));
reset role;
select pg_temp.ok('no push to blocked member',
  (select count(*) = 0 from public.group_notify_outbox where user_id = '22222222-2222-2222-2222-2222222c0a02'));
set local role authenticated;

-- Einstellungen
select pg_temp.as_user('22222222-2222-2222-2222-2222222c0a02');
select pg_temp.ok('notify default on', public.group_chat_notify_setting() = true);
select pg_temp.ok('notify can be switched off', public.group_chat_notify_setting(false) = false);
select pg_temp.ok('notify stays off', public.group_chat_notify_setting() = false);

-- Beendete Gruppe: nur lesen
reset role;
update public.training_private_groups set ended_at = now() where id = '9b000000-0000-0000-0000-0000000c0a01';
set local role authenticated;
select pg_temp.as_user('33333333-3333-3333-3333-3333333c0a03');
select pg_temp.ok('ended group read-only', (public.group_chat_list('9b000000-0000-0000-0000-0000000c0a01')->>'can_write')::boolean = false);
select pg_temp.ok('ended group refuses send', public.group_chat_send('9b000000-0000-0000-0000-0000000c0a01','x')->>'error' = 'closed');

-- Konto gelöscht: Name weg, Text bleibt, Anzeige «Gelöschtes Konto»
reset role;
select pg_temp.ok('max has messages before delete', exists (select 1 from public.group_chat_messages where sender_id = '22222222-2222-2222-2222-2222222c0a02'));
create temporary table qa_max_msgs as select id, body from public.group_chat_messages where sender_id = '22222222-2222-2222-2222-2222222c0a02';
grant all on qa_max_msgs to authenticated;
update public.group_chat_messages set body = body where sender_id = '22222222-2222-2222-2222-2222222c0a02';
select pg_temp.ok('other updates keep name', not exists (select 1 from public.group_chat_messages where sender_id = '22222222-2222-2222-2222-2222222c0a02' and sender_name = '—'));
-- Minimalschema: Sperren ohne cascade, vorher entfernen.
delete from public.contact_blocks where '22222222-2222-2222-2222-2222222c0a02' in (blocker_id, blocked_id);
delete from auth.users where id = '22222222-2222-2222-2222-2222222c0a02';
select pg_temp.ok('deleted account: stored name replaced', not exists (
  select 1 from public.group_chat_messages m join qa_max_msgs q on q.id = m.id where m.sender_name <> '—' or m.sender_id is not null));
select pg_temp.ok('deleted account: text kept', not exists (
  select 1 from public.group_chat_messages m join qa_max_msgs q on q.id = m.id where m.body is distinct from q.body));
set local role authenticated;
select pg_temp.as_user('33333333-3333-3333-3333-3333333c0a03');
select pg_temp.ok('deleted account: list shows deleted flag, no name', (
  select bool_and((x->>'sender_deleted')::boolean and x->>'sender_name' is null)
  from jsonb_array_elements(public.group_chat_list('9b000000-0000-0000-0000-0000000c0a01')->'messages') x
  where (x->>'id')::uuid in (select id from qa_max_msgs)));
select pg_temp.ok('living sender not flagged', (
  select bool_and(not (x->>'sender_deleted')::boolean and x->>'sender_name' is not null)
  from jsonb_array_elements(public.group_chat_list('9b000000-0000-0000-0000-0000000c0a01')->'messages') x
  where x->>'sender_id' is not null));

set local role authenticated;
-- Übersicht aller Gruppenchats (ANYVO Connect)
select pg_temp.as_user('33333333-3333-3333-3333-3333333c0a03');
select pg_temp.ok('inbox lists own group with title', (
  select count(*) = 1 and bool_and(x->>'title' = 'KV Chatdorf') from jsonb_array_elements(public.group_chat_inbox()) x));
select pg_temp.ok('inbox unread matches summary', (
  select (x->>'unread')::int = (public.group_chat_summary('9b000000-0000-0000-0000-0000000c0a01')->>'unread')::int
  from jsonb_array_elements(public.group_chat_inbox()) x));
select pg_temp.ok('inbox last matches summary', (
  select x->'last'->>'id' is not distinct from public.group_chat_summary('9b000000-0000-0000-0000-0000000c0a01')->'last'->>'id'
  from jsonb_array_elements(public.group_chat_inbox()) x));
select pg_temp.as_user('55555555-5555-5555-5555-5555555c0a05');
select pg_temp.ok('inbox empty after leaving', jsonb_array_length(public.group_chat_inbox()) = 0);
select pg_temp.as_user('66666666-6666-6666-6666-6666666c0a06');
select pg_temp.ok('inbox empty for stranger', jsonb_array_length(public.group_chat_inbox()) = 0);
select pg_temp.as_user('11111111-1111-1111-1111-1111111c0a01');
select pg_temp.ok('inbox lists group for owner', jsonb_array_length(public.group_chat_inbox()) = 1);
reset role;
select pg_temp.denied('anon cannot call inbox', $q$set local role anon; select public.group_chat_inbox()$q$);

reset role;
select 'GROUP_CHAT|PASS|assertions=' || count(*) from qa_assertions;
rollback;
