-- LOCAL ONLY: local Docker/Unix socket. All fixtures roll back.
-- Verifies 20261210120000_community_foundation.sql (Spec 7, PR G1):
-- Notbremse, neue Meldequellen/-gründe, Entscheide, Aufräumen.
\set ON_ERROR_STOP on
begin;
do $$ begin if inet_server_addr() is not null then raise exception 'Local Unix socket required'; end if; end $$;
create temporary table qa_assertions(label text);
grant all on qa_assertions to authenticated, anon;
create function pg_temp.ok(label text, condition boolean) returns void language plpgsql as $$
begin
 if condition is distinct from true then raise exception 'COMMUNITY G1 FAIL: %',label; end if;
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

insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,is_sso_user,is_anonymous)
select u, 'authenticated','authenticated', 'g1-'||n||'@local.test', now(),'{}','{}',now(),now(),false,false
from (values ('a1111111-1111-1111-1111-11111111d001'::uuid,'anna'),('b2222222-2222-2222-2222-22222222d002','bea')) t(u,n);

-- Notbremse
select pg_temp.ok('Start: shares an, board an, public aus',
  (select jsonb_object_agg(feature, enabled) from public.community_switches)
  = '{"shares":true,"board":true,"public":false}'::jsonb);
select pg_temp.ok('unbekannte Funktion = aus', public.community_switch_enabled('gibtsnicht') = false);

-- Bestehende Meldung vor der Prüfung bleibt gültig (alte Quelle/Grund).
insert into public.community_reports(reporter_id,reported_user_id,source,reason)
values ('a1111111-1111-1111-1111-11111111d001','b2222222-2222-2222-2222-22222222d002','contact','spam');
insert into public.community_reports(reporter_id,reported_user_id,source,reason,content_id)
values ('a1111111-1111-1111-1111-11111111d001','b2222222-2222-2222-2222-22222222d002','share','illegal',gen_random_uuid());
select pg_temp.ok('neue Quelle share + Grund illegal möglich',
  exists(select 1 from public.community_reports where source='share' and reason='illegal' and content_id is not null));
do $$ declare failed boolean := false; begin
  begin insert into public.community_reports(reporter_id,reported_user_id,source,reason)
        values ('a1111111-1111-1111-1111-11111111d001','b2222222-2222-2222-2222-22222222d002','erfunden','spam');
  exception when check_violation then failed := true; end;
  perform pg_temp.ok('unbekannte Quelle abgelehnt', failed);
end $$;
do $$ declare failed boolean := false; begin
  begin insert into public.community_reports(reporter_id,reported_user_id,source,reason,note)
        values ('a1111111-1111-1111-1111-11111111d001','b2222222-2222-2222-2222-22222222d002','contact','spam',repeat('x',1001));
  exception when check_violation then failed := true; end;
  perform pg_temp.ok('Notiz-Länge weiterhin begrenzt', failed);
end $$;

-- Entscheide und Aufräumen
insert into public.community_moderation_actions(content_type,content_id,target_user_id,action,reason_code,created_at,keep) values
 ('share',gen_random_uuid(),'b2222222-2222-2222-2222-22222222d002','hide','spam',now()-interval '7 months',false),
 ('share',gen_random_uuid(),'b2222222-2222-2222-2222-22222222d002','hide','spam',now()-interval '7 months',true),
 ('account',null,'b2222222-2222-2222-2222-22222222d002','mute','rules',now()-interval '1 month',false);
do $$ declare failed boolean := false; begin
  begin insert into public.community_moderation_actions(content_type,content_id,action,reason_code) values ('account',gen_random_uuid(),'ban','rules');
  exception when check_violation then failed := true; end;
  perform pg_temp.ok('Konto-Entscheid ohne content_id', failed);
end $$;
select public.community_purge();
select pg_temp.ok('alter Entscheid gelöscht, keep und junger bleiben',
  (select count(*) from public.community_moderation_actions where target_user_id='b2222222-2222-2222-2222-22222222d002') = 2
  and exists(select 1 from public.community_moderation_actions where keep));
select pg_temp.ok('Meldungen vom Aufräumen unberührt', (select count(*) from public.community_reports
  where reporter_id='a1111111-1111-1111-1111-11111111d001') = 2);

-- App-Rolle
set local role authenticated;
select pg_temp.as_user('a1111111-1111-1111-1111-11111111d001');
select pg_temp.ok('App liest Schalter über Funktion', public.community_switches_get() = '{"shares":true,"board":true,"public":false}'::jsonb);
select pg_temp.denied('kein direkter Zugriff auf Schalter', 'select * from public.community_switches');
select pg_temp.denied('Schalter nicht änderbar', 'update public.community_switches set enabled = true');
select pg_temp.denied('kein Zugriff auf Entscheide', 'select * from public.community_moderation_actions');
select pg_temp.denied('Aufräumen nicht aufrufbar', 'select public.community_purge()');
select pg_temp.denied('Hilfsfunktion nicht aufrufbar', 'select public.community_switch_enabled(''shares'')');
select pg_temp.ok('Melden nimmt illegal noch nicht an',
  public.community_report_submit('b2222222-2222-2222-2222-22222222d002','illegal') = 'invalid');
reset role;

select count(*) as passed from qa_assertions;
rollback;
