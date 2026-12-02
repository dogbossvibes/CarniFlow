-- LOCAL ONLY: local Docker/Unix socket. All fixtures roll back.
-- Verifies 20261203120000_training_group_exam_grounds.sql on top of the exams migration.
-- Fährtengelände-Planer: Fläche, Felder, Zuteilung, Sichtbarkeit.
\set ON_ERROR_STOP on
begin;
do $$ begin if inet_server_addr() is not null then raise exception 'Local Unix socket required'; end if; end $$;
create temporary table qa_assertions(label text);
grant all on qa_assertions to authenticated, anon;
create function pg_temp.ok(label text, condition boolean) returns void language plpgsql as $$
begin
 if condition is distinct from true then raise exception 'EXAM FAIL: %',label; end if;
 insert into qa_assertions values(label);
end $$;
create function pg_temp.fails(label text, expected text, command text) returns void language plpgsql as $$
declare got text := null;
begin
 begin execute command; exception when others then got := sqlerrm; end;
 if got is distinct from expected then raise exception 'EXAM FAIL: % (expected %, got %)', label, expected, coalesce(got,'success'); end if;
 insert into qa_assertions values(label);
end $$;
create function pg_temp.as_user(p uuid) returns void language sql as $$
 select set_config('request.jwt.claim.sub', p::text, true), set_config('request.jwt.claims', json_build_object('sub',p,'role','authenticated')::text, true);
$$;
create function pg_temp.g(a text, r jsonb) returns jsonb language sql as $$ select public.training_group_v1(a, r) $$;
create function pg_temp.j(a text, r jsonb) returns jsonb language sql as $$ select public.training_group_join_v1(a, r) $$;
create function pg_temp.x(a text, r jsonb) returns jsonb language sql as $$ select public.training_group_exam_v1(a, r) $$;
create function pg_temp.gr(a text, r jsonb) returns jsonb language sql as $$ select public.training_group_exam_ground_v1(a, r) $$;
create or replace function public.subscription_verified_initiator_v1() returns boolean language sql stable as $$ select true $$;
grant execute on function public.subscription_verified_initiator_v1() to authenticated;


-- Personen: Anna (Inhaberin), Bea (Mitglied), Carl (Mitglied, verlässt später), Dora (nicht in der Gruppe)
insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,is_sso_user,is_anonymous)
select u,'authenticated','authenticated','exam-'||n||'@local.test',now(),'{}','{}',now(),now(),false,false
from (values ('a1111111-1111-4111-8111-111111111111'::uuid,'anna'),('b2222222-2222-4222-8222-222222222222','bea'),
 ('c3333333-3333-4333-8333-333333333333','carl'),('d4444444-4444-4444-8444-444444444444','dora')) t(u,n);
insert into public.dogs(id,owner_id,name,breed) values
 ('a0000000-0000-4000-8000-00000000000a','a1111111-1111-4111-8111-111111111111','Ayla','Malinois'),
 ('b0000000-0000-4000-8000-0000000000b1','b2222222-2222-4222-8222-222222222222','Luna','DSH'),
 ('b0000000-0000-4000-8000-0000000000b2','b2222222-2222-4222-8222-222222222222','Kira',null),
 ('c0000000-0000-4000-8000-0000000000c1','c3333333-3333-4333-8333-333333333333','Rex',null),
 ('d0000000-0000-4000-8000-0000000000d1','d4444444-4444-4444-8444-444444444444','Fremd',null);

set local role authenticated;
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.g('create','{"groupId":"10000000-0000-4000-8000-000000000001","title":"Verein","displayName":"Anna"}');
create temporary table qa_code as select pg_temp.j('code_create','{"groupId":"10000000-0000-4000-8000-000000000001"}')->>'code' c;
select pg_temp.as_user('b2222222-2222-4222-8222-222222222222');
select pg_temp.j('request', jsonb_build_object('code',(select c from qa_code),'requestId','20000000-0000-4000-8000-000000000002','displayName','Bea'));
select pg_temp.as_user('c3333333-3333-4333-8333-333333333333');
select pg_temp.j('request', jsonb_build_object('code',(select c from qa_code),'requestId','20000000-0000-4000-8000-000000000003','displayName','Carl'));
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.j('approve','{"groupId":"10000000-0000-4000-8000-000000000001","requestId":"20000000-0000-4000-8000-000000000002"}');
select pg_temp.j('approve','{"groupId":"10000000-0000-4000-8000-000000000001","requestId":"20000000-0000-4000-8000-000000000003"}');

-- Statische Rechte
select pg_temp.ok('RLS an, keine Tabellenrechte für die App',
 (select relrowsecurity from pg_class where relname='training_private_exam_grounds')
 and not has_table_privilege('authenticated','public.training_private_exam_grounds','SELECT'));
select pg_temp.ok('nur die Schnittstelle ist aufrufbar',
 has_function_privilege('authenticated','public.training_group_exam_ground_v1(text,jsonb)','EXECUTE')
 and not has_function_privilege('anon','public.training_group_exam_ground_v1(text,jsonb)','EXECUTE')
 and not has_function_privilege('authenticated','public.training_private_ground_json(uuid,uuid,boolean)','EXECUTE'));

select pg_temp.x('create','{"groupId":"10000000-0000-4000-8000-000000000001","examId":"90000000-0000-4000-8000-000000000001","title":"Herbstprüfung","examDate":"2027-05-01","examKinds":["igp"],"practice":false}');
select pg_temp.as_user('b2222222-2222-4222-8222-222222222222');
select pg_temp.fails('Entwurf: Mitglied sieht keinen Plan','GROUP_UNAVAILABLE', $$select pg_temp.gr('get','{"examId":"90000000-0000-4000-8000-000000000001"}')$$);
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.ok('noch kein Plan: ground null',
 (select pg_temp.gr('get','{"examId":"90000000-0000-4000-8000-000000000001"}')->'ground') = 'null'::jsonb);
select pg_temp.x('publish','{"examId":"90000000-0000-4000-8000-000000000001"}');
select pg_temp.as_user('b2222222-2222-4222-8222-222222222222');
select pg_temp.x('enter','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000001","dogId":"b0000000-0000-4000-8000-0000000000b1","examType":"igp","examLevel":"2"}');
select pg_temp.fails('Mitglied speichert keinen Plan','GROUP_UNAVAILABLE',
 $$select pg_temp.gr('save','{"examId":"90000000-0000-4000-8000-000000000001","outline":[],"fields":[],"permissionOk":false}')$$);
select pg_temp.as_user('c3333333-3333-4333-8333-333333333333');
select pg_temp.x('enter','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000002","dogId":"c0000000-0000-4000-8000-0000000000c1","examType":"igp","examLevel":"1"}');

select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
create temporary table qa_plan(j jsonb);
grant all on qa_plan to authenticated;
insert into qa_plan values ('{"examId":"90000000-0000-4000-8000-000000000001","permissionOk":true,
 "terrain":{"barriers":[{"kind":"path","points":[{"lat":47.30,"lng":8.5049},{"lat":47.31,"lng":8.5049}]}],"access":{"lat":47.30,"lng":8.50},"windFrom":270,"firstLeg":"against"},
 "outline":[{"lat":47.30,"lng":8.50},{"lat":47.30,"lng":8.51},{"lat":47.31,"lng":8.51},{"lat":47.31,"lng":8.50}],
 "fields":[
  {"fieldId":"f1000000-0000-4000-8000-000000000001","label":"1","polygon":[{"lat":47.30,"lng":8.50},{"lat":47.30,"lng":8.505},{"lat":47.31,"lng":8.505},{"lat":47.31,"lng":8.50}],
   "entryId":"a1000000-0000-4000-8000-000000000001","layerUserId":"c3333333-3333-4333-8333-333333333333","layAt":"07:30","searchAt":"08:15","note":"Abgang am Feldweg","start":{"lat":47.3001,"lng":8.5001},"soil":"meadow","growth":"short","slope":"flat","sketch":{"points":[{"lat":47.302,"lng":8.501},{"lat":47.305,"lng":8.501},{"lat":47.305,"lng":8.503}],"articles":[{"lat":47.303,"lng":8.501},{"lat":47.305,"lng":8.5029}]}},
  {"fieldId":"f1000000-0000-4000-8000-000000000002","label":"2","polygon":[{"lat":47.30,"lng":8.505},{"lat":47.30,"lng":8.51},{"lat":47.31,"lng":8.51},{"lat":47.31,"lng":8.505}],
   "entryId":"a1000000-0000-4000-8000-000000000002","layerUserId":"b2222222-2222-4222-8222-222222222222","layAt":"07:40","searchAt":"08:10","sketch":{"points":[{"lat":47.302,"lng":8.506},{"lat":47.305,"lng":8.506},{"lat":47.305,"lng":8.508}],"articles":[{"lat":47.303,"lng":8.506},{"lat":47.305,"lng":8.5079}]}},
  {"fieldId":"f1000000-0000-4000-8000-000000000003","label":"Reserve","polygon":[{"lat":47.30,"lng":8.50},{"lat":47.30,"lng":8.501},{"lat":47.301,"lng":8.501}]}]}');
select pg_temp.fails('Zeit nur HH:MM','GROUP_INVALID_REQUEST',
 $$select pg_temp.gr('save', jsonb_set((select j from qa_plan), '{fields,0,layAt}', '"7:30"'))$$);
select pg_temp.fails('Feld braucht 3 Punkte','GROUP_INVALID_REQUEST',
 $$select pg_temp.gr('save', jsonb_set((select j from qa_plan), '{fields,0,polygon}', '[{"lat":47.3,"lng":8.5}]'))$$);
select pg_temp.fails('Nicht-Mitglied als Leger:in','GROUP_CONFLICT',
 $$select pg_temp.gr('save', jsonb_set((select j from qa_plan), '{fields,0,layerUserId}', '"d4444444-4444-4444-8444-444444444444"'))$$);
select pg_temp.fails('Anmeldung nicht zweimal','GROUP_CONFLICT',
 $$select pg_temp.gr('save', jsonb_set((select j from qa_plan), '{fields,1,entryId}', '"a1000000-0000-4000-8000-000000000001"'))$$);
select pg_temp.fails('Aufgezeichnete Linien werden nicht angenommen','GROUP_INVALID_REQUEST',
 $$select pg_temp.gr('save', jsonb_set((select j from qa_plan), '{fields,0,track}', '[]'))$$);
select pg_temp.fails('Wind nur in 45°-Schritten','GROUP_INVALID_REQUEST',
 $$select pg_temp.gr('save', jsonb_set((select j from qa_plan), '{terrain,windFrom}', '30'))$$);
select pg_temp.fails('Sperrlinie nur bekannter Art','GROUP_INVALID_REQUEST',
 $$select pg_temp.gr('save', jsonb_set((select j from qa_plan), '{terrain,barriers,0,kind}', '"river"'))$$);
select pg_temp.fails('Bodenart nur aus Liste','GROUP_INVALID_REQUEST',
 $$select pg_temp.gr('save', jsonb_set((select j from qa_plan), '{fields,0,soil}', '"sand"'))$$);
select pg_temp.fails('Skizze nur mit Punkten und Gegenständen','GROUP_INVALID_REQUEST',
 $$select pg_temp.gr('save', jsonb_set((select j from qa_plan), '{fields,0,sketch,steps}', '[]'))$$);
select pg_temp.fails('Skizze braucht mindestens 2 Punkte','GROUP_INVALID_REQUEST',
 $$select pg_temp.gr('save', jsonb_set((select j from qa_plan), '{fields,0,sketch,points}', '[{"lat":47.3,"lng":8.5}]'))$$);
select pg_temp.ok('Leitung speichert und sieht alles',
 (select jsonb_array_length(g->'fields')=3 and jsonb_array_length(g->'outline')=4 and (g->>'permissionOk')::boolean
  and jsonb_array_length(g->'fields'->1->'sketch'->'points')=3 and g->'fields'->2->'sketch'='null'::jsonb
  and (g->'terrain'->>'windFrom')::int=270 and g->'terrain'->'barriers'->0->>'kind'='path' and g->'fields'->0->>'soil'='meadow'
  from (select pg_temp.gr('save', (select j from qa_plan))->'ground' g) y));
create temporary table qa_ver as select (pg_temp.gr('get','{"examId":"90000000-0000-4000-8000-000000000001"}')->'ground'->>'updatedAtMs')::numeric ms;
grant all on qa_ver to authenticated;
select pg_temp.ok('gleicher Stand erneut ohne Basis: keine Änderung',
 (select (pg_temp.gr('save', (select j from qa_plan))->'ground'->>'updatedAtMs')::numeric = (select ms from qa_ver)));
select pg_temp.fails('Änderung ohne passende Basis = Konflikt','GROUP_CONFLICT',
 $$select pg_temp.gr('save', jsonb_set((select j from qa_plan), '{permissionOk}', 'false'))$$);
select pg_temp.ok('Änderung mit Basis',
 (select (pg_temp.gr('save', jsonb_set(jsonb_set((select j from qa_plan), '{permissionOk}', 'false'), '{baseUpdatedAtMs}', to_jsonb((select ms from qa_ver))))->'ground'->>'permissionOk')::boolean = false));

-- Sichtbarkeit
select pg_temp.as_user('c3333333-3333-4333-8333-333333333333');
select pg_temp.ok('Carl: legt Feld 1 (mit Notiz, Start, Skizze) und sucht in Feld 2 (ohne Notiz, ohne Skizze); keine Fläche, keine Reserve',
 (select g->'outline'='null'::jsonb and jsonb_array_length(g->'fields')=2
   and g->'fields'->0->>'note'='Abgang am Feldweg' and g->'fields'->0->>'layAt'='07:30' and g->'fields'->0->'start' is not null
   and g->'fields'->1->'note'='null'::jsonb and g->'fields'->1->'layAt'='null'::jsonb and g->'fields'->1->>'searchAt'='08:10'
   and g->'fields'->1->'layerUserId'='null'::jsonb and (r->>'canPlan')::boolean=false
   and jsonb_array_length(g->'fields'->0->'sketch'->'points')=3 and jsonb_array_length(g->'fields'->0->'sketch'->'articles')=2
   and not (g->'fields'->1 ? 'sketch') and not (g->'fields'->1 ? 'soil')
   and g->'fields'->0->>'growth'='short' and g->'terrain'->>'firstLeg'='against'
  from (select r, r->'ground' g from (select pg_temp.gr('get','{"examId":"90000000-0000-4000-8000-000000000001"}') r) z) y));
select pg_temp.fails('Mitglied speichert nicht','GROUP_UNAVAILABLE', $$select pg_temp.gr('save', (select j from qa_plan))$$);
select pg_temp.as_user('d4444444-4444-4444-8444-444444444444');
select pg_temp.fails('Nicht-Mitglied sieht nichts','GROUP_UNAVAILABLE', $$select pg_temp.gr('get','{"examId":"90000000-0000-4000-8000-000000000001"}')$$);

-- Zurückziehen: Feld bleibt, Bezug wird nicht mehr angezeigt
select pg_temp.as_user('b2222222-2222-4222-8222-222222222222');
select pg_temp.x('withdraw','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000001"}');
select pg_temp.ok('Bea: nach Zurückziehen nur noch das Feld, das sie legt',
 (select jsonb_array_length(g->'fields')=1 and g->'fields'->0->>'fieldId'='f1000000-0000-4000-8000-000000000002'
  from (select pg_temp.gr('get','{"examId":"90000000-0000-4000-8000-000000000001"}')->'ground' g) y));
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.ok('Leitung: Feld 1 bleibt, Anmeldung leer',
 (select g->'fields'->0->'entryId'='null'::jsonb and jsonb_array_length(g->'fields')=3
  from (select pg_temp.gr('get','{"examId":"90000000-0000-4000-8000-000000000001"}')->'ground' g) y));

-- Abo, Abschluss
select pg_temp.x('finish','{"examId":"90000000-0000-4000-8000-000000000001"}');
select pg_temp.fails('abgeschlossen: kein Speichern mehr','GROUP_CONFLICT',
 $$select pg_temp.gr('save', jsonb_set((select j from qa_plan), '{fields}', '[]'))$$);
reset role;
create or replace function public.subscription_verified_initiator_v1() returns boolean language sql stable as $$ select false $$;
set local role authenticated;
select pg_temp.fails('ohne Abo kein Speichern','TRACKING_ACTIVE_REQUIRED', $$select pg_temp.gr('save', (select j from qa_plan))$$);
reset role;
select pg_temp.ok('nichts gelöscht: Plan bleibt', exists(select 1 from public.training_private_exam_grounds where exam_id='90000000-0000-4000-8000-000000000001'));

select count(*) as passed_assertions from qa_assertions;
rollback;
