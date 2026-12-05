-- LOCAL ONLY: local Docker/Unix socket. All fixtures roll back.
-- Verifies 20261213120000_club_store_plans.sql (Spec 6 Vereins-Abo, Teil B2) on top of baseline,
-- the training-group chain and the club_plans migrations.
-- Store-Abo an eine Gruppe binden: Kauf, Verlängerung, Kündigung, Stufenwechsel, Erstattung,
-- Gratisplan ersetzen, Reservierung (Vereinsname vor dem Kauf), fremde/beendete Gruppe, Konto-Wechsel.
\set ON_ERROR_STOP on
begin;
do $$ begin if inet_server_addr() is not null then raise exception 'Local Unix socket required'; end if; end $$;
create temporary table qa_assertions(label text);
grant all on qa_assertions to authenticated, anon;
create function pg_temp.ok(label text, condition boolean) returns void language plpgsql as $$
begin
 if condition is distinct from true then raise exception 'CLUB STORE FAIL: %',label; end if;
 insert into qa_assertions values(label);
end $$;
create function pg_temp.fails(label text, expected text, command text) returns void language plpgsql as $$
declare got text := null;
begin
 begin execute command; exception when others then got := sqlerrm; end;
 if got is distinct from expected then raise exception 'CLUB STORE FAIL: % (expected %, got %)', label, expected, coalesce(got,'success'); end if;
 insert into qa_assertions values(label);
end $$;
create function pg_temp.as_user(p uuid) returns void language sql as $$
 select set_config('request.jwt.claim.sub', p::text, true), set_config('request.jwt.claims', json_build_object('sub',p,'role','authenticated')::text, true);
$$;
create function pg_temp.ms(i interval) returns bigint language sql as $$ select (extract(epoch from clock_timestamp() + i) * 1000)::bigint $$;
-- Ein Beleg wie ihn club-store.ts liefert.
create function pg_temp.rc(key text, product text, tier text, seats int, until_i interval, gives boolean default true,
  cancel boolean default false, refunded_i interval default null, env text default 'production') returns jsonb language sql as $$
 select jsonb_build_object('storeKey', key, 'productId', product, 'tier', tier, 'seatLimit', seats, 'environment', env,
  'givesAccess', gives, 'activeUntilMs', pg_temp.ms(until_i), 'periodEndMs', pg_temp.ms(until_i),
  'cancelAtPeriodEnd', cancel, 'refundedAtMs', case when refunded_i is null then null else pg_temp.ms(refunded_i) end) $$;
create function pg_temp.apply(owner uuid, attr text, receipts jsonb) returns jsonb language sql as $$
 select public.club_plan_store_apply_v1(owner, attr, receipts) $$;
create function pg_temp.st(r jsonb) returns text language sql as $$ select string_agg(x->>'status', ',') from jsonb_array_elements(r->'results') x $$;
-- Schreiben und Prüfen in getrennten Anweisungen (eine Anweisung sieht ihre eigenen Schreibvorgänge nicht).
create temporary table qa_last(st text);
grant all on qa_last to authenticated;
create function pg_temp.keep(r jsonb) returns void language sql as $$ delete from qa_last; insert into qa_last values (pg_temp.st(r)); $$;
create function pg_temp.last() returns text language sql as $$ select st from qa_last $$;

create table public.qa_sub_flag(on_ boolean not null);
insert into public.qa_sub_flag values (true);
grant select on public.qa_sub_flag to authenticated;
create or replace function public.subscription_verified_initiator_v1() returns boolean language sql stable as $$ select on_ from public.qa_sub_flag $$;
grant execute on function public.subscription_verified_initiator_v1() to authenticated;

-- Statische Rechte
select pg_temp.ok('Reservierungen für die App gesperrt',
 (select relrowsecurity from pg_class where relname='club_group_reservations')
 and not has_table_privilege('authenticated','public.club_group_reservations','SELECT')
 and not has_table_privilege('anon','public.club_group_reservations','SELECT'));
select pg_temp.ok('Nur der Server wendet Store-Belege an',
 not has_function_privilege('authenticated','public.club_plan_store_apply_v1(uuid,text,jsonb)','EXECUTE')
 and not has_function_privilege('anon','public.club_plan_store_apply_v1(uuid,text,jsonb)','EXECUTE')
 and has_function_privilege('service_role','public.club_plan_store_apply_v1(uuid,text,jsonb)','EXECUTE')
 and has_function_privilege('authenticated','public.club_plan_reserve_v1(jsonb)','EXECUTE')
 and not has_function_privilege('anon','public.club_plan_reserve_v1(jsonb)','EXECUTE'));

-- Anna (Käuferin), Bea (Organisatorin), Carl (fremd)
insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,is_sso_user,is_anonymous)
select u,'authenticated','authenticated','store-'||n||'@local.test',now(),'{}','{}',now(),now(),false,false
from (values ('a1111111-1111-4111-8111-111111111111'::uuid,'anna'),('b2222222-2222-4222-8222-222222222222','bea'),
 ('c3333333-3333-4333-8333-333333333333','carl')) t(u,n);
set local role authenticated;
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select public.training_group_v1('create','{"groupId":"10000000-0000-4000-8000-000000000001","title":"Verein G","displayName":"Anna"}');
select public.training_group_v1('create','{"groupId":"10000000-0000-4000-8000-000000000002","title":"Verein H","displayName":"Anna"}');
select public.training_group_v1('create','{"groupId":"10000000-0000-4000-8000-000000000003","title":"Verein K","displayName":"Anna"}');
select pg_temp.as_user('c3333333-3333-4333-8333-333333333333');
select public.training_group_v1('create','{"groupId":"10000000-0000-4000-8000-000000000009","title":"Fremd","displayName":"Carl"}');
reset role;
update public.qa_sub_flag set on_ = false;
create temporary table qa_members_before as select * from public.training_private_members;

-- Eingabe prüfen
select pg_temp.fails('unbekanntes Konto','CLUB_INVALID_REQUEST', $$select pg_temp.apply('f0000000-0000-4000-8000-00000000000f', null, '[]')$$);
select pg_temp.fails('falsche Stufe','CLUB_INVALID_REQUEST',
 $$select pg_temp.apply('a1111111-1111-4111-8111-111111111111', null, jsonb_build_array(pg_temp.rc('k0','p','gold',6,'30 days')))$$);
select pg_temp.fails('zu viele Plätze','CLUB_INVALID_REQUEST',
 $$select pg_temp.apply('a1111111-1111-4111-8111-111111111111', null, jsonb_build_array(pg_temp.rc('k0','p','club',501,'30 days')))$$);

-- Kauf ohne Zuordnung: nichts freigeschaltet
select pg_temp.keep(pg_temp.apply('a1111111-1111-4111-8111-111111111111', null, jsonb_build_array(pg_temp.rc('k1','anyvo_club_6_monthly','club',6,'30 days'))));
select pg_temp.ok('ohne Attribut: ausstehend',
 pg_temp.last() = 'pending_assignment'
 and not exists (select 1 from public.club_plans));
select pg_temp.keep(pg_temp.apply('a1111111-1111-4111-8111-111111111111', '10000000-0000-4000-8000-000000000009', jsonb_build_array(pg_temp.rc('k1','anyvo_club_6_monthly','club',6,'30 days'))));
select pg_temp.ok('fremde Gruppe: ausstehend',
 pg_temp.last() = 'pending_assignment'
 and not exists (select 1 from public.club_plans));
select pg_temp.keep(pg_temp.apply('a1111111-1111-4111-8111-111111111111', 'drop table', jsonb_build_array(pg_temp.rc('k1','anyvo_club_6_monthly','club',6,'30 days'))));
select pg_temp.ok('Unsinn im Attribut: ausstehend',
 pg_temp.last() = 'pending_assignment');
select pg_temp.keep(pg_temp.apply('a1111111-1111-4111-8111-111111111111', '10000000-0000-4000-8000-000000000001', jsonb_build_array(pg_temp.rc('k0','anyvo_club_6_monthly','club',6,'-1 day', false))));
select pg_temp.ok('abgelaufener, ungebundener Beleg wird ignoriert',
 pg_temp.last() = 'ignored'
 and not exists (select 1 from public.club_plans));

-- Kauf für eigene Gruppe G
select pg_temp.keep(pg_temp.apply('a1111111-1111-4111-8111-111111111111', '10000000-0000-4000-8000-000000000001', jsonb_build_array(pg_temp.rc('k1','anyvo_club_6_monthly','club',6,'30 days'))));
select pg_temp.ok('Kauf bindet an eigene Gruppe',
 pg_temp.last() = 'bound');
select pg_temp.ok('Plan: Store, Stufe, Plätze, Datum',
 (select count(*) = 1 and bool_and(source='store' and tier='club' and seat_limit=6 and store_key='k1' and store_environment='production'
   and active_until between now() + interval '29 days' and now() + interval '31 days' and ended_at is null)
  from public.club_plans where group_id='10000000-0000-4000-8000-000000000001'));
select pg_temp.ok('Käuferin hat Vereinsrechte, kein persönliches Active',
 public.club_rights_active('a1111111-1111-4111-8111-111111111111') and not public.is_pro_member('a1111111-1111-4111-8111-111111111111'));
select pg_temp.keep(pg_temp.apply('a1111111-1111-4111-8111-111111111111', '10000000-0000-4000-8000-000000000001', jsonb_build_array(pg_temp.rc('k1','anyvo_club_6_monthly','club',6,'30 days'))));
select pg_temp.ok('erneut angewendet: keine Doppelwirkung',
 pg_temp.last() = 'updated'
 and (select count(*) from public.club_plans) = 1);

-- Verlängerung, Kündigung, Stufenwechsel
select pg_temp.apply('a1111111-1111-4111-8111-111111111111', '10000000-0000-4000-8000-000000000001', jsonb_build_array(pg_temp.rc('k1','anyvo_club_6_monthly','club',6,'60 days')));
select pg_temp.ok('Verlängerung schiebt das Datum', (select active_until > now() + interval '59 days' from public.club_plans where store_key='k1'));
select pg_temp.apply('a1111111-1111-4111-8111-111111111111', null, jsonb_build_array(pg_temp.rc('k1','anyvo_club_6_monthly','club',6,'60 days', true, true)));
select pg_temp.ok('Kündigung: läuft bis Periodenende, nur Vermerk',
 (select cancel_at_period_end and ended_at is null and active_until > now() from public.club_plans where store_key='k1')
 and public.club_rights_active('a1111111-1111-4111-8111-111111111111'));
select pg_temp.apply('a1111111-1111-4111-8111-111111111111', '10000000-0000-4000-8000-000000000002', jsonb_build_array(pg_temp.rc('k1','anyvo_club_12_yearly','club',12,'365 days')));
select pg_temp.ok('Stufenwechsel: Stufe und Plätze aus dem Produkt; Attribut verschiebt nichts',
 (select seat_limit = 12 and store_product_id = 'anyvo_club_12_yearly' and group_id = '10000000-0000-4000-8000-000000000001' and not cancel_at_period_end
  from public.club_plans where store_key='k1')
 and not exists (select 1 from public.club_plans where group_id='10000000-0000-4000-8000-000000000002'));
select pg_temp.keep(pg_temp.apply('a1111111-1111-4111-8111-111111111111', '10000000-0000-4000-8000-000000000001',
   jsonb_build_array(pg_temp.rc('k1','anyvo_club_12_yearly','club',12,'365 days'), pg_temp.rc('k2','anyvo_club_20_monthly','club',20,'30 days'))));
select pg_temp.ok('zweites Abo für dieselbe Gruppe wird nicht gebunden',
 pg_temp.last() = 'updated,group_has_store_plan'
 and (select count(*) from public.club_plans) = 1);

-- Android-Stufenwechsel: altes Abo endet, neues kommt mit neuer ID für dieselbe Gruppe
select pg_temp.keep(pg_temp.apply('a1111111-1111-4111-8111-111111111111', '10000000-0000-4000-8000-000000000001',
   jsonb_build_array(pg_temp.rc('k1','anyvo_club_12_yearly','club',12,'-1 second', false), pg_temp.rc('k3','anyvo_clubplus_30_yearly','club_plus',30,'365 days'))));
select pg_temp.ok('Android-Wechsel: alter Plan endet, neuer übernimmt die Gruppe',
 pg_temp.last() = 'updated,bound'
 and (select tier = 'club_plus' and seat_limit = 30 from public.club_plans where store_key='k3' and ended_at is null)
 and (select ended_at is not null from public.club_plans where store_key='k1')
 and (select count(*) from public.club_plans) = 2);
select pg_temp.ok('Verein Plus: Käuferin hat Active über den Verein', public.is_pro_member('a1111111-1111-4111-8111-111111111111'));

-- Konto-Wechsel (Store-Abo jetzt bei Carl): nicht verlängern, nichts umhängen
select pg_temp.keep(pg_temp.apply('c3333333-3333-4333-8333-333333333333', '10000000-0000-4000-8000-000000000009',
   jsonb_build_array(pg_temp.rc('k3','anyvo_clubplus_30_yearly','club_plus',30,'730 days'))));
select pg_temp.ok('anderes Konto verlängert fremden Plan nicht',
 pg_temp.last() = 'owner_mismatch'
 and (select active_until < now() + interval '366 days' and group_id = '10000000-0000-4000-8000-000000000001' from public.club_plans where store_key='k3'));

-- Erstattung
select pg_temp.keep(pg_temp.apply('a1111111-1111-4111-8111-111111111111', null,
   jsonb_build_array(pg_temp.rc('k3','anyvo_clubplus_30_yearly','club_plus',30,'365 days', false, true, '-1 minute'))));
select pg_temp.ok('Erstattung: Rechte sofort weg, Zeile bleibt',
 pg_temp.last() = 'refunded'
 and (select ended_at is not null and active_until <= now() from public.club_plans where store_key='k3')
 and not public.club_rights_active('a1111111-1111-4111-8111-111111111111')
 and not public.is_pro_member('a1111111-1111-4111-8111-111111111111'));
select pg_temp.keep(pg_temp.apply('a1111111-1111-4111-8111-111111111111', null,
   jsonb_build_array(pg_temp.rc('k3','anyvo_clubplus_30_yearly','club_plus',30,'365 days', false, true, '-1 minute'))));
select pg_temp.ok('Erstattung erneut: unverändert',
 pg_temp.last() = 'ended');
select pg_temp.ok('Gruppe und Mitglieder unverändert',
 exists (select 1 from public.training_private_groups where id='10000000-0000-4000-8000-000000000001' and ended_at is null)
 and (select count(*) from public.training_private_members) = (select count(*) from qa_members_before));

-- Gratisplan läuft noch: Store ersetzt ihn ohne Lücke
select public.club_plan_admin_v1('grant','{"groupId":"10000000-0000-4000-8000-000000000003","tier":"club","seatLimit":12,"activeUntil":"2099-01-01T00:00:00Z","notes":"Gratis-Aktion"}');
select pg_temp.keep(pg_temp.apply('a1111111-1111-4111-8111-111111111111', '10000000-0000-4000-8000-000000000003', jsonb_build_array(pg_temp.rc('k4','anyvo_club_6_monthly','club',6,'30 days'))));
select pg_temp.ok('Store ersetzt Gratisplan, Datum = später von beiden',
 pg_temp.last() = 'bound'
 and (select active_until = '2099-01-01T00:00:00Z' and grant_until = '2099-01-01T00:00:00Z' and seat_limit = 6 from public.club_plans where store_key='k4')
 and (select ended_at is not null from public.club_plans where group_id='10000000-0000-4000-8000-000000000003' and source='grant'));
select pg_temp.apply('a1111111-1111-4111-8111-111111111111', null, jsonb_build_array(pg_temp.rc('k4','anyvo_club_6_monthly','club',6,'60 days')));
select pg_temp.ok('Verlängerung kürzt den Gratiszeitraum nicht', (select active_until = '2099-01-01T00:00:00Z' from public.club_plans where store_key='k4'));
select pg_temp.apply('a1111111-1111-4111-8111-111111111111', null, jsonb_build_array(pg_temp.rc('k4','anyvo_club_6_monthly','club',6,'60 days', false, true, '-1 minute')));
select pg_temp.ok('Erstattung lässt den Gratiszeitraum bestehen',
 (select ended_at is null and active_until = '2099-01-01T00:00:00Z' from public.club_plans where store_key='k4'));

-- Reservierung (Vereinsname vor dem Kauf)
set local role authenticated;
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
create temporary table qa_res as select (public.club_plan_reserve_v1('{"title":"HSV Musterdorf","displayName":"Anna"}')->>'groupId')::uuid id;
select pg_temp.ok('Reservierung wiederholbar, legt keine Gruppe an',
 (public.club_plan_reserve_v1('{"title":"HSV Musterdorf","displayName":"Anna M."}')->>'groupId')::uuid = (select id from qa_res));
select pg_temp.fails('leerer Vereinsname','CLUB_INVALID_REQUEST', $$select public.club_plan_reserve_v1('{"title":"  ","displayName":"Anna"}')$$);
select public.club_plan_reserve_v1('{"title":"A1","displayName":"A"}');
select public.club_plan_reserve_v1('{"title":"A2","displayName":"A"}');
select public.club_plan_reserve_v1('{"title":"A3","displayName":"A"}');
select public.club_plan_reserve_v1('{"title":"A4","displayName":"A"}');
select pg_temp.fails('höchstens 5 Reservierungen pro Tag','CLUB_CONFLICT', $$select public.club_plan_reserve_v1('{"title":"A5","displayName":"A"}')$$);
reset role;
select pg_temp.ok('noch keine Gruppe zur Reservierung', not exists (select 1 from public.training_private_groups where id = (select id from qa_res)));
select pg_temp.keep(pg_temp.apply('c3333333-3333-4333-8333-333333333333', (select id::text from qa_res), jsonb_build_array(pg_temp.rc('k5','anyvo_club_6_monthly','club',6,'30 days'))));
select pg_temp.ok('fremde Reservierung bindet nicht',
 pg_temp.last() = 'pending_assignment'
 and not exists (select 1 from public.training_private_groups where id = (select id from qa_res)));
select pg_temp.keep(pg_temp.apply('a1111111-1111-4111-8111-111111111111', (select id::text from qa_res), jsonb_build_array(pg_temp.rc('k6','anyvo_club_20_monthly','club',20,'30 days'))));
select pg_temp.ok('Kauf mit Reservierung legt die Gruppe an und bindet',
 pg_temp.last() = 'bound'
 and exists (select 1 from public.training_private_groups where id = (select id from qa_res) and owner_id='a1111111-1111-4111-8111-111111111111' and title='HSV Musterdorf')
 and exists (select 1 from public.training_private_members where group_id = (select id from qa_res) and user_id='a1111111-1111-4111-8111-111111111111' and display_name='Anna M.' and left_at is null)
 and (select used_at is not null from public.club_group_reservations where id = (select id from qa_res))
 and (select seat_limit = 20 from public.club_plans where store_key='k6'));

-- Sandbox-Testkauf (nur für freigegebene Testkonten, Auswahl im Server-Code)
select pg_temp.keep(pg_temp.apply('a1111111-1111-4111-8111-111111111111', '10000000-0000-4000-8000-000000000002',
   jsonb_build_array(pg_temp.rc('k7','anyvo_club_6_monthly','club',6,'1 hour', true, false, null, 'sandbox'))));
select pg_temp.ok('Sandbox-Kauf markiert',
 pg_temp.last() = 'bound'
 and (select store_environment = 'sandbox' and notes = 'Sandbox-Testkauf' from public.club_plans where store_key='k7'));

-- Beendete Gruppe: Store-Plan wird nicht verlängert
update public.training_private_groups set ended_at = now() where id = '10000000-0000-4000-8000-000000000002';
select pg_temp.keep(pg_temp.apply('a1111111-1111-4111-8111-111111111111', null, jsonb_build_array(pg_temp.rc('k7','anyvo_club_6_monthly','club',6,'30 days', true, false, null, 'sandbox'))));
select pg_temp.ok('beendete Gruppe: keine Verlängerung',
 pg_temp.last() = 'owner_mismatch'
 and (select active_until < now() + interval '2 hours' from public.club_plans where store_key='k7'));

-- Status für die App
set local role authenticated;
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.ok('my_status nennt Quelle und Kündigungsvermerk',
 (select bool_and(p ? 'source' and p ? 'cancelAtPeriodEnd') and count(*) >= 2
  from jsonb_array_elements(public.club_plan_v1('my_status','{}')->'ownedPlans') p));
select pg_temp.ok('abgelaufene Gruppe: letzter Plan für die Leitung',
 (select r->'club' = 'null'::jsonb and r->'lastPlan'->>'tier' = 'club_plus' and r->'lastPlan'->>'source' = 'store'
  from (select public.club_plan_v1('group_status','{"groupId":"10000000-0000-4000-8000-000000000001"}') r) x));
reset role;

select count(*) as club_store_assertions from qa_assertions;
rollback;
