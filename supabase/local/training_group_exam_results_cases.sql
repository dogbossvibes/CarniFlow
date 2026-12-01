-- LOCAL ONLY: local Docker/Unix socket. All fixtures roll back.
-- Verifies 20261202120000_training_group_exam_results.sql on top of the exams migration.
-- Prüfungsplaner Teil 3: Ergebnis der Vereinsprüfung (Leitung trägt ein, Mitglied bestätigt).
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
create function pg_temp.r(a text, r jsonb) returns jsonb language sql as $$ select public.training_group_exam_result_v1(a, r) $$;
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
 (select relrowsecurity from pg_class where relname='training_private_exam_results')
 and not has_table_privilege('authenticated','public.training_private_exam_results','SELECT')
 and not has_table_privilege('anon','public.training_private_exam_results','SELECT'));
select pg_temp.ok('nur die Schnittstelle ist aufrufbar',
 has_function_privilege('authenticated','public.training_group_exam_result_v1(text,jsonb)','EXECUTE')
 and not has_function_privilege('anon','public.training_group_exam_result_v1(text,jsonb)','EXECUTE')
 and not has_function_privilege('authenticated','public.training_private_exam_sections(jsonb)','EXECUTE')
 and not has_function_privilege('authenticated','public.training_private_exam_result_json(uuid)','EXECUTE'));

-- Prüfung ausschreiben, Bea und Carl melden sich an
select pg_temp.x('create','{"groupId":"10000000-0000-4000-8000-000000000001","examId":"90000000-0000-4000-8000-000000000001","title":"Herbstprüfung","examDate":"2027-05-01","examKinds":["igp","bh"],"practice":false}');
select pg_temp.as_user('b2222222-2222-4222-8222-222222222222');
select pg_temp.fails('Entwurf: Mitglied sieht keine Ergebnisse','GROUP_UNAVAILABLE', $$select pg_temp.r('list','{"examId":"90000000-0000-4000-8000-000000000001"}')$$);
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.fails('Entwurf: noch kein Ergebnis','GROUP_CONFLICT',
 $$select pg_temp.r('set','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000001","sections":[]}')$$);
select pg_temp.x('publish','{"examId":"90000000-0000-4000-8000-000000000001"}');
select pg_temp.as_user('b2222222-2222-4222-8222-222222222222');
select pg_temp.x('enter','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000001","dogId":"b0000000-0000-4000-8000-0000000000b1","examType":"igp","examLevel":"2"}');
select pg_temp.as_user('c3333333-3333-4333-8333-333333333333');
select pg_temp.x('enter','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000002","dogId":"c0000000-0000-4000-8000-0000000000c1","examType":"bh"}');

-- Eintragen nur durch die Leitung
select pg_temp.fails('Mitglied trägt kein Ergebnis ein','GROUP_UNAVAILABLE',
 $$select pg_temp.r('set','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000002","sections":[]}')$$);
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.fails('Punkte über Maximum','GROUP_INVALID_REQUEST',
 $$select pg_temp.r('set','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000001","sections":[{"key":"A","label":"Fährte","points":101,"maxPoints":100}]}')$$);
select pg_temp.fails('doppelte Abteilung','GROUP_INVALID_REQUEST',
 $$select pg_temp.r('set','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000001","sections":[{"key":"A","label":"Fährte"},{"key":"A","label":"Fährte"}]}')$$);
select pg_temp.fails('unbekanntes Feld in Abteilung','GROUP_INVALID_REQUEST',
 $$select pg_temp.r('set','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000001","sections":[{"key":"A","label":"Fährte","x":1}]}')$$);
select pg_temp.fails('unbekannte Anmeldung','GROUP_UNAVAILABLE',
 $$select pg_temp.r('set','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000009","sections":[]}')$$);
select pg_temp.ok('Ergebnis: Summe und Maximum aus den Abteilungen, wartet auf Bestätigung',
 (select r->>'state'='pending' and (r->>'totalPoints')::numeric=257 and (r->>'maxPoints')::numeric=300 and (r->>'passed')::boolean and r->>'rating'='G'
  from (select pg_temp.r('set','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000001","sections":[{"key":"A","label":"Fährte","points":92,"maxPoints":100},{"key":"B","label":"Unterordnung","points":84,"maxPoints":100},{"key":"C","label":"Schutzdienst","points":81,"maxPoints":100}],"passed":true,"rating":"G","placement":3}')->'result' r) y));
select pg_temp.r('set','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000002","sections":[{"key":"A","label":"Unterordnung","passed":true},{"key":"B","label":"Verkehrsteil","passed":true}],"passed":true}');
select pg_temp.ok('Leitung sieht alle Ergebnisse',
 (select jsonb_array_length(pg_temp.r('list','{"examId":"90000000-0000-4000-8000-000000000001"}')->'results')) = 2);

-- Sichtbarkeit: jedes Mitglied nur das eigene; Nicht-Mitglied nichts
select pg_temp.as_user('b2222222-2222-4222-8222-222222222222');
select pg_temp.ok('Mitglied sieht nur das eigene Ergebnis',
 (select jsonb_array_length(l->'results')=1 and l->'results'->0->>'entryId'='a1000000-0000-4000-8000-000000000001' and (l->>'canEnter')::boolean=false
  from (select pg_temp.r('list','{"examId":"90000000-0000-4000-8000-000000000001"}') l) y));
select pg_temp.fails('fremdes Ergebnis nicht bestätigen','GROUP_UNAVAILABLE',
 $$select pg_temp.r('respond','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000002","response":"accept"}')$$);
select pg_temp.fails('ungültige Antwort','GROUP_INVALID_REQUEST',
 $$select pg_temp.r('respond','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000001","response":"maybe"}')$$);
select pg_temp.as_user('d4444444-4444-4444-8444-444444444444');
select pg_temp.fails('Nicht-Mitglied sieht nichts','GROUP_UNAVAILABLE', $$select pg_temp.r('list','{"examId":"90000000-0000-4000-8000-000000000001"}')$$);

-- Bestätigen, «Stimmt nicht», Korrektur
select pg_temp.as_user('b2222222-2222-4222-8222-222222222222');
select pg_temp.ok('Mitglied meldet «Stimmt nicht»',
 (select pg_temp.r('respond','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000001","response":"decline"}')->'result'->>'state') = 'declined');
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.ok('gleiche Werte erneut: Stand bleibt',
 (select pg_temp.r('set','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000001","sections":[{"key":"A","label":"Fährte","points":92,"maxPoints":100},{"key":"B","label":"Unterordnung","points":84,"maxPoints":100},{"key":"C","label":"Schutzdienst","points":81,"maxPoints":100}],"passed":true,"rating":"G","placement":3}')->'result'->>'state') = 'declined');
select pg_temp.ok('Korrektur: wartet wieder auf Bestätigung',
 (select pg_temp.r('set','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000001","sections":[{"key":"A","label":"Fährte","points":94,"maxPoints":100},{"key":"B","label":"Unterordnung","points":84,"maxPoints":100},{"key":"C","label":"Schutzdienst","points":81,"maxPoints":100}],"passed":true,"rating":"G","placement":2}')->'result'->>'state') = 'pending');
select pg_temp.x('finish','{"examId":"90000000-0000-4000-8000-000000000001"}');
select pg_temp.as_user('b2222222-2222-4222-8222-222222222222');
select pg_temp.ok('nach Abschluss bestätigen',
 (select r->>'state'='accepted' and (r->>'totalPoints')::numeric=259
  from (select pg_temp.r('respond','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000001","response":"accept"}')->'result' r) y));
select pg_temp.ok('Bestätigen ist wiederholbar',
 (select pg_temp.r('respond','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000001","response":"accept"}')->'result'->>'state') = 'accepted');
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.ok('abgeschlossen: Leitung kann noch korrigieren',
 (select pg_temp.r('set','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000002","sections":[{"key":"A","label":"Unterordnung","passed":true},{"key":"B","label":"Verkehrsteil","passed":false}],"passed":false}')->'result'->>'passed') = 'false');

-- Abo, ehemaliges Mitglied, Konto gelöscht
reset role;
create or replace function public.subscription_verified_initiator_v1() returns boolean language sql stable as $$ select false $$;
set local role authenticated;
select pg_temp.fails('ohne Abo kein Eintragen','TRACKING_ACTIVE_REQUIRED',
 $$select pg_temp.r('set','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000002","sections":[]}')$$);
reset role;
create temporary table qa_carl as select epoch from public.training_private_members
 where group_id='10000000-0000-4000-8000-000000000001' and user_id='c3333333-3333-4333-8333-333333333333';
grant select on qa_carl to authenticated;
set local role authenticated;
select pg_temp.as_user('c3333333-3333-4333-8333-333333333333');
select pg_temp.g('leave', jsonb_build_object('groupId','10000000-0000-4000-8000-000000000001','membershipId',(select epoch from qa_carl)));
select pg_temp.fails('ehemaliges Mitglied bestätigt nicht mehr','GROUP_UNAVAILABLE',
 $$select pg_temp.r('respond','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000002","response":"accept"}')$$);
reset role;
select pg_temp.ok('Prüfungsbuch unberührt', not exists(select 1 from pg_proc where proname='training_group_exam_result_v1' and prosrc ~* 'dog_exam_results\s'));
delete from public.dogs where owner_id='b2222222-2222-4222-8222-222222222222';
delete from auth.users where id='b2222222-2222-4222-8222-222222222222';
select pg_temp.ok('Konto gelöscht: Anmeldung und Ergebnis weg, anderes bleibt',
 not exists(select 1 from public.training_private_exam_results where entry_id='a1000000-0000-4000-8000-000000000001')
 and exists(select 1 from public.training_private_exam_results where entry_id='a1000000-0000-4000-8000-000000000002'));

select count(*) as passed_assertions from qa_assertions;
rollback;
