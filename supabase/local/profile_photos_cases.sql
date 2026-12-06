-- LOCAL ONLY: local Docker/Unix socket. All fixtures roll back.
-- Verifies 20261217120000_profile_photos.sql (Profilbild in Anyvis):
-- wer das Bild sieht, Schreiben nur eigenes, Melden hält das Bild fest.
\set ON_ERROR_STOP on
begin;
do $$ begin if inet_server_addr() is not null then raise exception 'Local Unix socket required'; end if; end $$;
create temporary table qa_assertions(label text);
grant all on qa_assertions to authenticated, anon;
create function pg_temp.ok(label text, condition boolean) returns void language plpgsql as $$
begin
 if condition is distinct from true then raise exception 'PROFILE PHOTO FAIL: %',label; end if;
 insert into qa_assertions values(label);
end $$;
create function pg_temp.fails(label text, command text) returns void language plpgsql as $$
declare blocked boolean := false;
begin
 begin execute command; exception when others then blocked:=true; end;
 perform pg_temp.ok(label,blocked);
end $$;
create function pg_temp.as_user(p uuid) returns void language sql as $$
 select set_config('request.jwt.claim.sub', p::text, true), set_config('request.jwt.claims', json_build_object('sub',p,'role','authenticated')::text, true);
$$;

-- ANNA, BEA (Kontakte), CARL (fremd), DORA (gleiche Gruppe wie Anna),
-- TRAINER + KIM (Trainer-Kundin), EVA (Kontakt von Anna, aber blockiert).
insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,is_sso_user,is_anonymous)
select u, 'authenticated','authenticated', 'pp-'||n||'@local.test', now(),'{}','{}',now(),now(),false,false
from (values
 ('a1111111-1111-1111-1111-11111111d001'::uuid,'anna'),('b2222222-2222-2222-2222-22222222d002','bea'),
 ('c3333333-3333-3333-3333-33333333d003','carl'),('d4444444-4444-4444-4444-44444444d004','dora'),
 ('e5555555-5555-5555-5555-55555555d005','trainer'),('f6666666-6666-6666-6666-66666666d006','kim'),
 ('a7777777-7777-7777-7777-77777777d007','eva')) t(u,n);

insert into public.connections(owner_user_id,connected_user_id,status,connection_type) values
 ('a1111111-1111-1111-1111-11111111d001','b2222222-2222-2222-2222-22222222d002','accepted','contact'),
 ('b2222222-2222-2222-2222-22222222d002','a1111111-1111-1111-1111-11111111d001','accepted','contact'),
 ('e5555555-5555-5555-5555-55555555d005','f6666666-6666-6666-6666-66666666d006','accepted','trainer_client'),
 ('a1111111-1111-1111-1111-11111111d001','a7777777-7777-7777-7777-77777777d007','accepted','contact'),
 ('a1111111-1111-1111-1111-11111111d001','c3333333-3333-3333-3333-33333333d003','pending','contact');
insert into public.contact_blocks(blocker_id,blocked_id) values
 ('a7777777-7777-7777-7777-77777777d007','a1111111-1111-1111-1111-11111111d001');
insert into public.training_private_groups(id,owner_id,title,create_request) values
 ('9b000000-0000-0000-0000-00000000d001','d4444444-4444-4444-4444-44444444d004','KV Testdorf','{}');
insert into public.training_private_members(group_id,user_id,epoch,display_name) values
 ('9b000000-0000-0000-0000-00000000d001','a1111111-1111-1111-1111-11111111d001',gen_random_uuid(),'Anna');

-- Hochgeladene Dateien (Storage-Zeilen wie nach dem Upload).
insert into storage.objects(bucket_id,name) values
 ('profile-photos','a1111111-1111-1111-1111-11111111d001/1765000000001.jpg'),
 ('profile-photos','a1111111-1111-1111-1111-11111111d001/1765000000002.jpg'),
 ('profile-photos','e5555555-5555-5555-5555-55555555d005/1765000000003.jpg');

set local role authenticated;

-- ── Setzen ──────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1111111-1111-1111-1111-11111111d001');
select pg_temp.ok('first photo has no previous path',
  public.profile_photo_set('a1111111-1111-1111-1111-11111111d001/1765000000001.jpg') is null);
select pg_temp.ok('second photo returns the previous path',
  public.profile_photo_set('a1111111-1111-1111-1111-11111111d001/1765000000002.jpg') = 'a1111111-1111-1111-1111-11111111d001/1765000000001.jpg');
select pg_temp.fails('cannot point to a foreign folder',
  $q$select public.profile_photo_set('e5555555-5555-5555-5555-55555555d005/1765000000003.jpg')$q$);
select pg_temp.fails('cannot point to a missing file',
  $q$select public.profile_photo_set('a1111111-1111-1111-1111-11111111d001/1765000000009.jpg')$q$);
select pg_temp.fails('no direct table writes',
  $q$insert into public.profile_photos(user_id,path) values ('a1111111-1111-1111-1111-11111111d001','a1111111-1111-1111-1111-11111111d001/1765000000001.jpg')$q$);
select pg_temp.fails('cannot upload into a foreign folder',
  $q$insert into storage.objects(bucket_id,name) values ('profile-photos','b2222222-2222-2222-2222-22222222d002/1765000000004.jpg')$q$);
select pg_temp.fails('only <zeitstempel>.jpg names',
  $q$insert into storage.objects(bucket_id,name) values ('profile-photos','a1111111-1111-1111-1111-11111111d001/x.png')$q$);
select pg_temp.ok('owner sees own current and old file',
  (select count(*) from storage.objects where bucket_id='profile-photos') = 2);

-- Trainer setzt auch ein Bild.
select pg_temp.as_user('e5555555-5555-5555-5555-55555555d005');
select pg_temp.ok('trainer sets photo', public.profile_photo_set('e5555555-5555-5555-5555-55555555d005/1765000000003.jpg') is null);

-- ── Wer sieht was ───────────────────────────────────────────────────────────
select pg_temp.as_user('b2222222-2222-2222-2222-22222222d002');
select pg_temp.ok('contact sees the path',
  (select count(*) from public.profile_photo_paths(array['a1111111-1111-1111-1111-11111111d001'::uuid,'e5555555-5555-5555-5555-55555555d005'])) = 1);
select pg_temp.ok('contact reads only the current file',
  (select array_agg(name) from storage.objects where bucket_id='profile-photos') = array['a1111111-1111-1111-1111-11111111d001/1765000000002.jpg']);
select pg_temp.ok('no direct table read of others', (select count(*) from public.profile_photos) = 0);

select pg_temp.as_user('d4444444-4444-4444-4444-44444444d004');
select pg_temp.ok('group leader sees member photo',
  (select count(*) from public.profile_photo_paths(array['a1111111-1111-1111-1111-11111111d001'::uuid])) = 1);

select pg_temp.as_user('f6666666-6666-6666-6666-66666666d006');
select pg_temp.ok('client sees trainer photo',
  (select count(*) from public.profile_photo_paths(array['e5555555-5555-5555-5555-55555555d005'::uuid])) = 1);
select pg_temp.ok('client does not see unrelated Anna',
  (select count(*) from public.profile_photo_paths(array['a1111111-1111-1111-1111-11111111d001'::uuid])) = 0);

select pg_temp.as_user('c3333333-3333-3333-3333-33333333d003');
select pg_temp.ok('pending request sees nothing',
  (select count(*) from public.profile_photo_paths(array['a1111111-1111-1111-1111-11111111d001'::uuid])) = 0);
select pg_temp.ok('stranger reads no file', (select count(*) from storage.objects where bucket_id='profile-photos') = 0);
select pg_temp.ok('stranger cannot report', public.profile_photo_report('a1111111-1111-1111-1111-11111111d001') = 'not_allowed');

select pg_temp.as_user('a7777777-7777-7777-7777-77777777d007');
select pg_temp.ok('blocked contact sees nothing',
  (select count(*) from public.profile_photo_paths(array['a1111111-1111-1111-1111-11111111d001'::uuid])) = 0);

-- ── Melden hält das Bild fest ───────────────────────────────────────────────
select pg_temp.as_user('b2222222-2222-2222-2222-22222222d002');
select pg_temp.ok('contact reports the photo', public.profile_photo_report('a1111111-1111-1111-1111-11111111d001', 'Bitte prüfen') = 'ok');
select pg_temp.ok('report keeps the path as evidence',
  (select source = 'profile_photo' and reason = 'inappropriate'
      and context->0->>'path' = 'a1111111-1111-1111-1111-11111111d001/1765000000002.jpg'
   from public.community_reports where reporter_id = 'b2222222-2222-2222-2222-22222222d002'));
select pg_temp.ok('cannot report someone without photo', public.profile_photo_report('d4444444-4444-4444-4444-44444444d004') in ('invalid','not_allowed'));
delete from storage.objects where bucket_id='profile-photos';
select pg_temp.ok('contact cannot delete the file', (select count(*) from storage.objects where bucket_id='profile-photos') = 1);

select pg_temp.as_user('a1111111-1111-1111-1111-11111111d001');
delete from storage.objects where bucket_id='profile-photos';
select pg_temp.ok('owner deletes old file, reported file stays',
  (select array_agg(name) from storage.objects where bucket_id='profile-photos') = array['a1111111-1111-1111-1111-11111111d001/1765000000002.jpg']);
select pg_temp.ok('clear returns the path', public.profile_photo_clear() = 'a1111111-1111-1111-1111-11111111d001/1765000000002.jpg');
select pg_temp.ok('clear twice returns null', public.profile_photo_clear() is null);

select pg_temp.as_user('b2222222-2222-2222-2222-22222222d002');
select pg_temp.ok('after clearing nobody sees a photo',
  (select count(*) from public.profile_photo_paths(array['a1111111-1111-1111-1111-11111111d001'::uuid])) = 0);

reset role;
update public.community_reports set status = 'resolved', resolved_at = now() where source = 'profile_photo';
set local role authenticated;
select pg_temp.as_user('a1111111-1111-1111-1111-11111111d001');
delete from storage.objects where bucket_id='profile-photos';
select pg_temp.ok('after review the file can be deleted', (select count(*) from storage.objects where bucket_id='profile-photos') = 0);

reset role;
select pg_temp.ok('existing report sources still allowed',
  (select pg_get_constraintdef(oid) from pg_constraint where conname='community_reports_source_check') ~ 'chat_message' and (select pg_get_constraintdef(oid) from pg_constraint where conname='community_reports_source_check')
     ~ 'group_message' and (select pg_get_constraintdef(oid) from pg_constraint where conname='community_reports_source_check')
     ~ 'share' and (select pg_get_constraintdef(oid) from pg_constraint where conname='community_reports_source_check')
     ~ 'profile_photo');
select 'PROFILE_PHOTOS|PASS|assertions=' || count(*) from qa_assertions;
rollback;
