-- LOCAL ONLY: local Docker/Unix socket. All fixtures roll back.
-- Verifies 20261226120000_usage_stats.sql (Nutzungsmessung):
-- anonyme Ereignisse ohne Konto, feste Ereignisliste, Auswertung nur für das ANYVO-Team,
-- nur Summen, kleine Gruppen ausgeblendet, Löschung nach 13 Monaten.
\set ON_ERROR_STOP on
begin;
do $$ begin if inet_server_addr() is not null then raise exception 'Local Unix socket required'; end if; end $$;
create temporary table qa_assertions(label text);
grant all on qa_assertions to authenticated, anon, service_role;
create function pg_temp.ok(label text, condition boolean) returns void language plpgsql as $$
begin
 if condition is distinct from true then raise exception 'USAGE STATS FAIL: %',label; end if;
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

-- Die Tabelle hat keine Spalte, die eine Person oder ein Gerät kennzeichnet.
select pg_temp.ok('keine Konto-/Geräte-/Zeitspalte',
  not exists (select 1 from information_schema.columns where table_schema='public' and table_name='usage_events'
              and column_name in ('user_id','owner_id','device_id','created_at','ip','session_id','install_id')));

-- 8 neue Konten vor 20 Tagen (Kohorte), 1 interne Testperson, 1 Admin.
insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,is_sso_user,is_anonymous)
select ('00000000-0000-0000-0000-0000000000'||lpad(i::text,2,'0'))::uuid,'authenticated','authenticated','us-'||i||'@local.test',now(),'{}','{}',
       now() - interval '20 days', now(), false, false
from generate_series(1,10) i;
insert into public.profiles(id) select id from auth.users where email like 'us-%@local.test' on conflict do nothing;
update public.profiles set is_internal_tester = true where id = '00000000-0000-0000-0000-000000000009';
insert into public.app_admins(user_id) values ('00000000-0000-0000-0000-000000000010');

-- Konten 1–6 legen am ersten Tag einen Hund an, 1–4 trainieren in den ersten 7 Tagen,
-- 1–2 haben ein Abo, Konto 1 trainiert auch in Woche 1 nach der Startwoche.
insert into public.dogs(id, owner_id, name, created_at)
select gen_random_uuid(), ('00000000-0000-0000-0000-0000000000'||lpad(i::text,2,'0'))::uuid, 'Hund '||i, now() - interval '20 days' + interval '2 hours'
from generate_series(1,6) i;
insert into public.training_sessions(owner_id, dog_id, category, session_date, created_at)
select d.owner_id, d.id, 'IGP', current_date - 18, now() - interval '18 days'
from public.dogs d where d.owner_id in (select ('00000000-0000-0000-0000-0000000000'||lpad(i::text,2,'0'))::uuid from generate_series(1,4) i);
insert into public.subscriptions(user_id, status, plan)
select ('00000000-0000-0000-0000-0000000000'||lpad(i::text,2,'0'))::uuid, 'active', 'active' from generate_series(1,2) i;

-- ── Stufe 2: Ereignisse ─────────────────────────────────────────────────────
reset role;
select set_config('request.jwt.claim.sub', '', true);
set local role anon;
select pg_temp.ok('ohne Anmeldung schreibbar (kein Konto im Protokoll)', public.log_usage_events('[{"event":"onboarding_done","platform":"ios"}]') = 1);
select pg_temp.fails('anon sieht keine Zahlen', 'select public.usage_stats(12)');
select pg_temp.fails('anon liest keine Ereignisse', 'select count(*) from public.usage_events');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-000000000001');
set local role authenticated;
select pg_temp.ok('gültige Ereignisse werden angenommen', public.log_usage_events(jsonb_build_array(
  jsonb_build_object('event','app_opened','platform','ios','app_version','1.0.9','locale','de'),
  jsonb_build_object('event','area_opened','detail','training','platform','android','locale','gsw'),
  jsonb_build_object('event','onboarding_step','detail','2','platform','ios','day',(current_date - 3)::text)
)) = 3);
select pg_temp.ok('ungültige werden still übersprungen', public.log_usage_events(jsonb_build_array(
  jsonb_build_object('event','dog_name','detail','bello','platform','ios'),
  jsonb_build_object('event','feature_used','detail','Notiz: Bello war super','platform','ios'),
  jsonb_build_object('event','app_opened','platform','windows'),
  jsonb_build_object('event','app_opened','platform','ios','app_version','47.3712, 8.5417'),
  jsonb_build_object('event','app_opened','platform','ios','locale','de-CH'),
  '"kein Objekt"'::jsonb
)) = 0);
select pg_temp.ok('höchstens 50 je Aufruf', public.log_usage_events(
  (select jsonb_agg(jsonb_build_object('event','app_opened','platform','ios')) from generate_series(1,80))) = 50);
select pg_temp.fails('Ereignisse nicht direkt lesbar', 'select count(*) from public.usage_events');
select pg_temp.fails('Ereignisse nicht direkt schreibbar', $q$insert into public.usage_events(event,platform) values ('app_opened','ios')$q$);
select pg_temp.fails('Admin-Liste nicht lesbar', 'select count(*) from public.app_admins');
select pg_temp.fails('sich selbst zum Admin machen geht nicht', $q$insert into public.app_admins(user_id) values ('00000000-0000-0000-0000-000000000001')$q$);
select pg_temp.ok('kein Zugang zu den Zahlen', public.usage_stats_access() = false);
select pg_temp.fails('Zahlen nur für das Team', 'select public.usage_stats(12)');
select pg_temp.fails('Löschjob nicht aufrufbar', 'select public.usage_events_purge()');
reset role;

select pg_temp.ok('Tag zurückdatiert (offline) bleibt', exists (select 1 from public.usage_events where event='onboarding_step' and day = current_date - 3));
select pg_temp.as_user('00000000-0000-0000-0000-000000000001');
set local role authenticated;
select public.log_usage_events(jsonb_build_array(jsonb_build_object('event','paywall_viewed','detail','track','platform','ios','day','2020-01-01'),
                                                 jsonb_build_object('event','paywall_viewed','detail','track','platform','ios','day','2999-01-01')));
reset role;
select pg_temp.ok('zu alter oder künftiger Tag wird heute', (select count(*) from public.usage_events where event='paywall_viewed' and day = current_date) = 2);

-- ── Auswertung als Admin ────────────────────────────────────────────────────
select pg_temp.as_user('00000000-0000-0000-0000-000000000010');
set local role authenticated;
select pg_temp.ok('Admin hat Zugang', public.usage_stats_access());
create temporary table qa_stats as select public.usage_stats(12) as s;
reset role;
select pg_temp.ok('Testkonto und Admin zählen nicht', (select (s->>'new_accounts')::int from qa_stats) = 8);
select pg_temp.ok('Funnel Basis 8', (select (s->'funnel'->>'base')::int from qa_stats) = 8);
select pg_temp.ok('Hund nach 1 Tag 75 %', (select (s->'funnel'->>'dog_1d')::int from qa_stats) = 75);
select pg_temp.ok('Training in 7 Tagen 50 %', (select (s->'funnel'->>'training_7d')::int from qa_stats) = 50);
select pg_temp.ok('Abo 25 %', (select (s->'funnel'->>'subscription')::int from qa_stats) = 25);
select pg_temp.ok('Median bis Training 2 Tage', (select (s->'funnel'->>'median_days_to_training')::numeric from qa_stats) = 2.0);
select pg_temp.ok('Abo gesamt 2', (select (s->>'with_subscription')::int from qa_stats) = 2);
select pg_temp.ok('Kohorte mit 8 Konten', (select (c->>'size')::int from qa_stats, jsonb_array_elements(s->'cohorts') c) = 8);
select pg_temp.ok('W4 noch offen (null)', (select c->'w4' from qa_stats, jsonb_array_elements(s->'cohorts') c) = 'null'::jsonb);
select pg_temp.ok('app_opened (51) erscheint', exists (select 1 from qa_stats, jsonb_array_elements(s->'events') e where e->>'event'='app_opened' and (e->>'count')::int = 51));
select pg_temp.ok('Ereignisse unter 5 ausgeblendet', not exists (select 1 from qa_stats, jsonb_array_elements(s->'events') e where e->>'event' in ('area_opened','onboarding_step','paywall_viewed')));
select pg_temp.ok('Ergebnis enthält keine Konto-IDs', (select s::text from qa_stats) !~ '00000000-0000-0000-0000-0000000000');

-- Kleine Gruppe: nur 4 neue Konten im Fenster → Funnel null.
delete from qa_stats;
update auth.users set created_at = now() - interval '200 days' where id in ('00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000008');
select pg_temp.as_user('00000000-0000-0000-0000-000000000010');
set local role authenticated;
insert into qa_stats select public.usage_stats(12);
reset role;
select pg_temp.ok('Gruppe unter 5: Funnel ausgeblendet', (select s->'funnel' from qa_stats) = 'null'::jsonb);
select pg_temp.ok('Gruppe unter 5: Kohortenwerte ausgeblendet', (select c->'w1' from qa_stats, jsonb_array_elements(s->'cohorts') c) = 'null'::jsonb);

-- ── Tagesgrenze gegen Missbrauch ────────────────────────────────────────────
savepoint vor_grenze;
insert into public.usage_events(event, platform) select 'app_opened','ios' from generate_series(1,200000);
set local role anon;
select pg_temp.ok('ab 200000 am Tag nimmt nichts mehr an', public.log_usage_events('[{"event":"app_opened","platform":"ios"}]') = 0);
reset role;
rollback to savepoint vor_grenze;

-- ── Löschung nach 13 Monaten ────────────────────────────────────────────────
insert into public.usage_events(event, platform, day) values ('app_opened','ios', current_date - interval '14 months'), ('app_opened','ios', current_date - interval '12 months');
set local role service_role;
select pg_temp.ok('Purge löscht nur Alte', public.usage_events_purge() = 1);
reset role;
select pg_temp.ok('12 Monate alt bleibt', exists (select 1 from public.usage_events where day = (current_date - interval '12 months')::date));

select 'USAGE_STATS|PASS|assertions='||count(*) from qa_assertions;
rollback;
