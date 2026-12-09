-- LOCAL ONLY: local Docker/Unix socket. All fixtures roll back.
-- Verifies 20261216120000_notify_quiet_hours.sql (Ruhezeiten für Mitteilungen).
\set ON_ERROR_STOP on
begin;
do $$ begin if inet_server_addr() is not null then raise exception 'Local Unix socket required'; end if; end $$;
create temporary table qa_assertions(label text);
create function pg_temp.ok(label text, condition boolean) returns void language plpgsql as $$
begin
 if condition is distinct from true then raise exception 'QUIET HOURS FAIL: %',label; end if;
 insert into qa_assertions values(label);
end $$;

-- Zeitrechnung (Winter: UTC+1, Sommer: UTC+2)
select pg_temp.ok('22:30 local waits until 07:00 next day',
  public.group_notify_quiet_until('2026-12-10 21:30:00+00') = '2026-12-11 06:00:00+00');
select pg_temp.ok('05:00 local waits until 07:00 same day',
  public.group_notify_quiet_until('2026-12-10 04:00:00+00') = '2026-12-10 06:00:00+00');
select pg_temp.ok('20:59 local sends now', public.group_notify_quiet_until('2026-12-10 19:59:00+00') is null);
select pg_temp.ok('07:00 local sends now', public.group_notify_quiet_until('2026-12-10 06:00:00+00') is null);
select pg_temp.ok('summer time: 21:10 local waits until 07:00 local',
  public.group_notify_quiet_until('2026-07-10 19:10:00+00') = '2026-07-11 05:00:00+00');

insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,is_sso_user,is_anonymous)
values ('11111111-1111-1111-1111-11111111a001','authenticated','authenticated','qh@local.test',now(),'{}','{}',now(),now(),false,false);
insert into public.profiles(id,full_name,username,role,push_token,locale)
values ('11111111-1111-1111-1111-11111111a001','Q Test','qhtest','user','tok-q','de-CH');

-- Nachts: Mitteilung und Umfrage warten, andere Arten nicht.
insert into public.group_notify_outbox(user_id,kind,title,body,data,created_at) values
 ('11111111-1111-1111-1111-11111111a001','group_announcement','A','a','{}','2026-12-10 22:00:00+00'),
 ('11111111-1111-1111-1111-11111111a001','umfrage','U','u','{}','2026-12-10 22:00:00+00'),
 ('11111111-1111-1111-1111-11111111a001','group_chat','C','c','{}','2026-12-10 22:00:00+00'),
 ('11111111-1111-1111-1111-11111111a001','track_ready','T','t','{}','2026-12-10 22:00:00+00'),
 ('11111111-1111-1111-1111-11111111a001','group_announcement','D','d','{}','2026-12-10 12:00:00+00');
select pg_temp.ok('night announcement and poll wait',
  (select count(*) = 2 and bool_and(send_after = '2026-12-11 06:00:00+00') from public.group_notify_outbox where title in ('A','U')));
select pg_temp.ok('other kinds and day announcement send now',
  (select bool_and(send_after is null) from public.group_notify_outbox where title in ('C','T','D')));

-- Versand nimmt nur fällige Zeilen (ohne Transport: zählt Versuche nur für die gewählten).
update public.group_notify_outbox set created_at = clock_timestamp() - interval '1 hour';
update public.group_notify_outbox set send_after = clock_timestamp() + interval '5 hours' where title in ('A','U');
select public.group_notify_send();
select pg_temp.ok('waiting rows not picked', (select bool_and(attempts = 0 and sent_at is null) from public.group_notify_outbox where title in ('A','U')));
select pg_temp.ok('due rows picked', (select bool_and(attempts = 1) from public.group_notify_outbox where title in ('C','T','D')));
update public.group_notify_outbox set send_after = clock_timestamp() - interval '1 minute' where title in ('A','U');
select public.group_notify_send();
select pg_temp.ok('after 07:00 rows picked', (select bool_and(attempts = 1) from public.group_notify_outbox where title in ('A','U')));

select pg_temp.ok('send stays service_role only',
  not has_function_privilege('authenticated','public.group_notify_send()','EXECUTE')
  and has_function_privilege('service_role','public.group_notify_send()','EXECUTE'));

select 'QUIET_HOURS|PASS|assertions=' || count(*) from qa_assertions;
rollback;
