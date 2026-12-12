-- LOCAL ONLY: local Docker/Unix socket. All fixtures roll back.
-- Verifies 20261222120000_group_chat_images.sql (Bilder im Gruppen-/Vereinschat).
\set ON_ERROR_STOP on
begin;
do $$ begin if inet_server_addr() is not null then raise exception 'Local Unix socket required'; end if; end $$;
create temporary table qa_assertions(label text);
grant all on qa_assertions to authenticated, anon;
create temporary table qa_ids(k text primary key, v uuid);
grant all on qa_ids to authenticated;
create function pg_temp.ok(label text, condition boolean) returns void language plpgsql as $$
begin
 if condition is distinct from true then raise exception 'GROUP CHAT IMAGES FAIL: %',label; end if;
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

-- Bestehende Textnachricht vor dem Bild-Teil bleibt gültig.
insert into public.group_chat_messages(group_id,sender_id,sender_name,body) values ('9b000000-0000-0000-0000-0000000c0a01','11111111-1111-1111-1111-1111111c0a01','Lea','Alter Text');

set local role authenticated;

-- ── Hochladen ──
select pg_temp.as_user('22222222-2222-2222-2222-2222222c0a02');
insert into storage.objects(bucket_id,name,owner) values ('group-chat-images','9b000000-0000-0000-0000-0000000c0a01/22222222-2222-2222-2222-2222222c0a02/aaaaaaaa-0000-4000-8000-000000000001.jpg','22222222-2222-2222-2222-2222222c0a02'),('group-chat-images','9b000000-0000-0000-0000-0000000c0a01/22222222-2222-2222-2222-2222222c0a02/aaaaaaaa-0000-4000-8000-000000000002.jpg','22222222-2222-2222-2222-2222222c0a02');
select pg_temp.ok('member uploads into own folder', (select count(*) = 2 from storage.objects where bucket_id='group-chat-images'));
select pg_temp.denied('member cannot upload into someone else''s folder',
  $q$insert into storage.objects(bucket_id,name,owner) values ('group-chat-images','9b000000-0000-0000-0000-0000000c0a01/33333333-3333-3333-3333-3333333c0a03/aaaaaaaa-0000-4000-8000-0000000000ff.jpg','22222222-2222-2222-2222-2222222c0a02')$q$);
select pg_temp.denied('wrong file name refused',
  $q$insert into storage.objects(bucket_id,name,owner) values ('group-chat-images','9b000000-0000-0000-0000-0000000c0a01/22222222-2222-2222-2222-2222222c0a02/bild.png','22222222-2222-2222-2222-2222222c0a02')$q$);
with u as (update storage.objects set name = name || 'x' where bucket_id='group-chat-images' returning 1) select pg_temp.ok('no update of images', count(*) = 0) from u;
with d as (delete from storage.objects where bucket_id='group-chat-images' returning 1) select pg_temp.ok('no delete of images', count(*) = 0) from d;
select pg_temp.as_user('66666666-6666-6666-6666-6666666c0a06');
select pg_temp.denied('outsider cannot upload',
  $q$insert into storage.objects(bucket_id,name,owner) values ('group-chat-images','9b000000-0000-0000-0000-0000000c0a01/66666666-6666-6666-6666-6666666c0a06/aaaaaaaa-0000-4000-8000-000000000004.jpg','66666666-6666-6666-6666-6666666c0a06')$q$);
select pg_temp.as_user('55555555-5555-5555-5555-5555555c0a05');
select pg_temp.denied('left member cannot upload',
  $q$insert into storage.objects(bucket_id,name,owner) values ('group-chat-images','9b000000-0000-0000-0000-0000000c0a01/55555555-5555-5555-5555-5555555c0a05/aaaaaaaa-0000-4000-8000-000000000005.jpg','55555555-5555-5555-5555-5555555c0a05')$q$);

-- Vor dem Senden sieht nur Max seine Dateien.
select pg_temp.as_user('33333333-3333-3333-3333-3333333c0a03');
select pg_temp.ok('unsent upload invisible to others', (select count(*) = 0 from storage.objects where bucket_id='group-chat-images'));
select pg_temp.as_user('22222222-2222-2222-2222-2222222c0a02');
select pg_temp.ok('uploader sees own unsent files', (select count(*) = 2 from storage.objects where bucket_id='group-chat-images'));

-- ── Senden ──
select pg_temp.ok('send refuses file that was never uploaded',
  public.group_chat_send_images('9b000000-0000-0000-0000-0000000c0a01', '', '[{"path":"9b000000-0000-0000-0000-0000000c0a01/22222222-2222-2222-2222-2222222c0a02/aaaaaaaa-0000-4000-8000-000000000009.jpg","w":10,"h":10}]')->>'error' = 'invalid');
select pg_temp.ok('send refuses foreign path',
  public.group_chat_send_images('9b000000-0000-0000-0000-0000000c0a01', '', '[{"path":"9b000000-0000-0000-0000-0000000c0a01/33333333-3333-3333-3333-3333333c0a03/aaaaaaaa-0000-4000-8000-000000000003.jpg","w":10,"h":10}]')->>'error' = 'invalid');
select pg_temp.ok('send refuses duplicate path',
  public.group_chat_send_images('9b000000-0000-0000-0000-0000000c0a01', '', '[{"path":"9b000000-0000-0000-0000-0000000c0a01/22222222-2222-2222-2222-2222222c0a02/aaaaaaaa-0000-4000-8000-000000000001.jpg","w":10,"h":10},{"path":"9b000000-0000-0000-0000-0000000c0a01/22222222-2222-2222-2222-2222222c0a02/aaaaaaaa-0000-4000-8000-000000000001.jpg","w":10,"h":10}]')->>'error' = 'invalid');
select pg_temp.ok('send refuses 5 images',
  public.group_chat_send_images('9b000000-0000-0000-0000-0000000c0a01', 'x', ('['||repeat('{"path":"9b000000-0000-0000-0000-0000000c0a01/22222222-2222-2222-2222-2222222c0a02/aaaaaaaa-0000-4000-8000-000000000001.jpg","w":1,"h":1},',4)||'{"path":"9b000000-0000-0000-0000-0000000c0a01/22222222-2222-2222-2222-2222222c0a02/aaaaaaaa-0000-4000-8000-000000000001.jpg","w":1,"h":1}]')::jsonb)->>'error' = 'invalid');
select pg_temp.ok('send refuses empty list', public.group_chat_send_images('9b000000-0000-0000-0000-0000000c0a01', 'x', '[]')->>'error' = 'invalid');
select pg_temp.ok('send refuses bad size', public.group_chat_send_images('9b000000-0000-0000-0000-0000000c0a01', '', '[{"path":"9b000000-0000-0000-0000-0000000c0a01/22222222-2222-2222-2222-2222222c0a02/aaaaaaaa-0000-4000-8000-000000000001.jpg","w":"x","h":10}]')->>'error' = 'invalid');
insert into qa_ids select 'img1', (public.group_chat_send_images('9b000000-0000-0000-0000-0000000c0a01', '  ',
  '[{"path":"9b000000-0000-0000-0000-0000000c0a01/22222222-2222-2222-2222-2222222c0a02/aaaaaaaa-0000-4000-8000-000000000001.jpg","w":1600,"h":1200,"extra":"weg"},{"path":"9b000000-0000-0000-0000-0000000c0a01/22222222-2222-2222-2222-2222222c0a02/aaaaaaaa-0000-4000-8000-000000000002.jpg","w":1200,"h":1600}]')->'message'->>'id')::uuid;
select pg_temp.ok('image message without text stored', (select v is not null from qa_ids where k='img1'));
select pg_temp.ok('json lists images in order, only path/w/h',
  (select m->'images' = '[{"path":"9b000000-0000-0000-0000-0000000c0a01/22222222-2222-2222-2222-2222222c0a02/aaaaaaaa-0000-4000-8000-000000000001.jpg","w":1600,"h":1200},{"path":"9b000000-0000-0000-0000-0000000c0a01/22222222-2222-2222-2222-2222222c0a02/aaaaaaaa-0000-4000-8000-000000000002.jpg","w":1200,"h":1600}]'::jsonb and m->>'body' = '' and (m->>'has_images')::boolean
   from (select public.group_chat_list('9b000000-0000-0000-0000-0000000c0a01')->'messages'->0 m) s));
insert into qa_ids select 'cap', (public.group_chat_send_images('9b000000-0000-0000-0000-0000000c0a01', 'Malu nach dem Training',
  '[{"path":"9b000000-0000-0000-0000-0000000c0a01/22222222-2222-2222-2222-2222222c0a02/aaaaaaaa-0000-4000-8000-000000000001.jpg","w":10,"h":10}]')->'message'->>'id')::uuid;
select pg_temp.ok('same file may be reused with caption', (select v is not null from qa_ids where k='cap'));
select pg_temp.ok('old text-only send unchanged', public.group_chat_send('9b000000-0000-0000-0000-0000000c0a01','nur Text')->'message'->>'body' = 'nur Text');
select pg_temp.ok('old send still refuses empty text', public.group_chat_send('9b000000-0000-0000-0000-0000000c0a01','  ')->>'error' = 'invalid');

-- ── Lesen ──
select pg_temp.as_user('33333333-3333-3333-3333-3333333c0a03');
select pg_temp.ok('member reads sent images', (select count(*) = 2 from storage.objects where bucket_id='group-chat-images'));
select pg_temp.as_user('66666666-6666-6666-6666-6666666c0a06');
select pg_temp.ok('outsider reads nothing', (select count(*) = 0 from storage.objects where bucket_id='group-chat-images'));
select pg_temp.ok('outsider cannot send images', public.group_chat_send_images('9b000000-0000-0000-0000-0000000c0a01', '', '[{"path":"9b000000-0000-0000-0000-0000000c0a01/66666666-6666-6666-6666-6666666c0a06/aaaaaaaa-0000-4000-8000-000000000004.jpg","w":1,"h":1}]')->>'error' = 'no_access');
select pg_temp.as_user('55555555-5555-5555-5555-5555555c0a05');
select pg_temp.ok('left member reads nothing', (select count(*) = 0 from storage.objects where bucket_id='group-chat-images'));

-- Blockierung: Nina blockiert Max → sieht seine Bilder nicht mehr.
reset role;
insert into public.contact_blocks(blocker_id, blocked_id) values ('33333333-3333-3333-3333-3333333c0a03','22222222-2222-2222-2222-2222222c0a02');
set local role authenticated;
select pg_temp.as_user('33333333-3333-3333-3333-3333333c0a03');
select pg_temp.ok('blocked sender images hidden', (select count(*) = 0 from storage.objects where bucket_id='group-chat-images'));
reset role;
delete from public.contact_blocks where blocker_id = '33333333-3333-3333-3333-3333333c0a03';
set local role authenticated;

-- ── Push ──
reset role;
select pg_temp.ok('push for image-only shows photo label, in locale',
  (select bool_and(case when user_id = '11111111-1111-1111-1111-1111111c0a01' then body = 'Max: 📷 Bild' else true end) and count(*) >= 1
   from public.group_notify_outbox where kind = 'group_chat'));
set local role authenticated;

-- ── Zurückziehen / Ausblenden ──
select pg_temp.as_user('22222222-2222-2222-2222-2222222c0a02');
select public.group_chat_withdraw((select v from qa_ids where k='img1'));
select pg_temp.as_user('33333333-3333-3333-3333-3333333c0a03');
select pg_temp.ok('withdrawn: P2 unreadable, P1 still readable via caption message',
  (select array_agg(name order by name) = array['9b000000-0000-0000-0000-0000000c0a01/22222222-2222-2222-2222-2222222c0a02/aaaaaaaa-0000-4000-8000-000000000001.jpg'] from storage.objects where bucket_id='group-chat-images'));
select pg_temp.ok('withdrawn message has no images in json',
  (select bool_and(m->'images' = 'null'::jsonb) from jsonb_array_elements(public.group_chat_list('9b000000-0000-0000-0000-0000000c0a01')->'messages') m
   where m->>'state' = 'withdrawn'));
select pg_temp.as_user('44444444-4444-4444-4444-4444444c0a04');
select pg_temp.ok('organizer hides caption message', public.group_chat_hide((select v from qa_ids where k='cap')));
select pg_temp.as_user('33333333-3333-3333-3333-3333333c0a03');
select pg_temp.ok('hidden: no image readable any more', (select count(*) = 0 from storage.objects where bucket_id='group-chat-images'));
select pg_temp.as_user('22222222-2222-2222-2222-2222222c0a02');
select pg_temp.ok('sender still sees own files', (select count(*) = 2 from storage.objects where bucket_id='group-chat-images'));
reset role;
select pg_temp.ok('nothing deleted: rows and files kept',
  (select count(*) = 2 from storage.objects where bucket_id='group-chat-images')
  and (select count(*) = 2 from public.group_chat_messages where images is not null));
set local role authenticated;

-- ── Einstellung der Leitung ──
select pg_temp.as_user('33333333-3333-3333-3333-3333333c0a03');
select pg_temp.ok('member reads setting, cannot change',
  public.group_chat_image_settings('9b000000-0000-0000-0000-0000000c0a01', false) = '{"enabled":true,"can_change":false}'::jsonb);
select pg_temp.as_user('66666666-6666-6666-6666-6666666c0a06');
select pg_temp.ok('outsider gets null', public.group_chat_image_settings('9b000000-0000-0000-0000-0000000c0a01') is null);
select pg_temp.as_user('44444444-4444-4444-4444-4444444c0a04');
select pg_temp.ok('organizer switches images off', public.group_chat_image_settings('9b000000-0000-0000-0000-0000000c0a01', false) = '{"enabled":false,"can_change":true}'::jsonb);
select pg_temp.as_user('22222222-2222-2222-2222-2222222c0a02');
select pg_temp.ok('send refused when off', public.group_chat_send_images('9b000000-0000-0000-0000-0000000c0a01', '', '[{"path":"9b000000-0000-0000-0000-0000000c0a01/22222222-2222-2222-2222-2222222c0a02/aaaaaaaa-0000-4000-8000-000000000001.jpg","w":1,"h":1}]')->>'error' = 'images_off');
select pg_temp.denied('upload refused when off',
  $q$insert into storage.objects(bucket_id,name,owner) values ('group-chat-images','9b000000-0000-0000-0000-0000000c0a01/22222222-2222-2222-2222-2222222c0a02/aaaaaaaa-0000-4000-8000-000000000006.jpg','22222222-2222-2222-2222-2222222c0a02')$q$);
select pg_temp.ok('text still works when off', public.group_chat_send('9b000000-0000-0000-0000-0000000c0a01','Text geht') ? 'message');
select pg_temp.as_user('11111111-1111-1111-1111-1111111c0a01');
select pg_temp.ok('owner switches back on', (public.group_chat_image_settings('9b000000-0000-0000-0000-0000000c0a01', true)->>'enabled')::boolean);

-- ── Beendete Gruppe ──
reset role;
update public.training_private_groups set ended_at = now() where id = '9b000000-0000-0000-0000-0000000c0a01';
set local role authenticated;
select pg_temp.as_user('22222222-2222-2222-2222-2222222c0a02');
select pg_temp.ok('closed group refuses image send', public.group_chat_send_images('9b000000-0000-0000-0000-0000000c0a01', '', '[{"path":"9b000000-0000-0000-0000-0000000c0a01/22222222-2222-2222-2222-2222222c0a02/aaaaaaaa-0000-4000-8000-000000000001.jpg","w":1,"h":1}]')->>'error' = 'closed');

reset role;
select pg_temp.denied('anon cannot send images', $q$set local role anon; select public.group_chat_send_images('9b000000-0000-0000-0000-0000000c0a01','','[]')$q$);
reset role;
select pg_temp.ok('bucket is private, jpeg only, 10 MB',
  (select not public and file_size_limit = 10485760 and allowed_mime_types = array['image/jpeg'] from storage.buckets where id = 'group-chat-images'));
select 'GROUP_CHAT_IMAGES|PASS|assertions=' || count(*) from qa_assertions;
rollback;
