-- LOCAL ONLY: local Docker/Unix socket. All fixtures roll back.
-- Verifies 20261201120000_training_group_exams.sql on top of baseline and the group chain.
-- Prüfungsplaner Teil 2: Vereinsprüfung (Rechte, Sichtbarkeit, «Ich starte», Helfer:innen).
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
create or replace function public.subscription_verified_initiator_v1() returns boolean language sql stable as $$ select true $$;
grant execute on function public.subscription_verified_initiator_v1() to authenticated;

-- Statische Rechte
select pg_temp.ok('RLS an, keine Tabellenrechte für die App',
 (select bool_and(relrowsecurity) from pg_class where relname in ('training_private_exams','training_private_exam_entries','training_private_exam_helpers'))
 and not has_table_privilege('authenticated','public.training_private_exams','SELECT')
 and not has_table_privilege('authenticated','public.training_private_exam_entries','INSERT')
 and not has_table_privilege('anon','public.training_private_exam_helpers','SELECT'));
select pg_temp.ok('nur die Schnittstelle ist aufrufbar',
 has_function_privilege('authenticated','public.training_group_exam_v1(text,jsonb)','EXECUTE')
 and not has_function_privilege('anon','public.training_group_exam_v1(text,jsonb)','EXECUTE')
 and not has_function_privilege('authenticated','public.training_private_exam_json(uuid,boolean)','EXECUTE')
 and not has_function_privilege('authenticated','public.training_private_exam_fields(jsonb)','EXECUTE'));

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

-- Anlegen nur wer plant
select pg_temp.as_user('b2222222-2222-4222-8222-222222222222');
select pg_temp.fails('Mitglied darf keine Prüfung anlegen','GROUP_UNAVAILABLE',
 $$select pg_temp.x('create','{"groupId":"10000000-0000-4000-8000-000000000001","examId":"90000000-0000-4000-8000-000000000009","title":"X","examDate":"2027-05-01","examKinds":["bh"],"practice":false}')$$);
select pg_temp.as_user('d4444444-4444-4444-8444-444444444444');
select pg_temp.fails('Nicht-Mitglied sieht keine Liste','GROUP_UNAVAILABLE',
 $$select pg_temp.x('list','{"groupId":"10000000-0000-4000-8000-000000000001"}')$$);
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.fails('Meldeschluss nach Prüfungstag','GROUP_INVALID_REQUEST',
 $$select pg_temp.x('create','{"groupId":"10000000-0000-4000-8000-000000000001","examId":"90000000-0000-4000-8000-000000000009","title":"X","examDate":"2027-05-01","entryDeadline":"2027-05-02","examKinds":["bh"],"practice":false}')$$);
select pg_temp.fails('ungültiges Datum','GROUP_INVALID_REQUEST',
 $$select pg_temp.x('create','{"groupId":"10000000-0000-4000-8000-000000000001","examId":"90000000-0000-4000-8000-000000000009","title":"X","examDate":"2027-02-30","examKinds":["bh"],"practice":false}')$$);
select pg_temp.fails('Link nur https','GROUP_INVALID_REQUEST',
 $$select pg_temp.x('create','{"groupId":"10000000-0000-4000-8000-000000000001","examId":"90000000-0000-4000-8000-000000000009","title":"X","examDate":"2027-05-01","examKinds":["bh"],"practice":false,"officialUrl":"http://www.tkgs.ch/x"}')$$);
select pg_temp.fails('unbekannte Prüfungsart','GROUP_INVALID_REQUEST',
 $$select pg_temp.x('create','{"groupId":"10000000-0000-4000-8000-000000000001","examId":"90000000-0000-4000-8000-000000000009","title":"X","examDate":"2027-05-01","examKinds":["zz"],"practice":false}')$$);
select pg_temp.fails('unbekannte Helferrolle','GROUP_INVALID_REQUEST',
 $$select pg_temp.x('create','{"groupId":"10000000-0000-4000-8000-000000000001","examId":"90000000-0000-4000-8000-000000000009","title":"X","examDate":"2027-05-01","examKinds":["bh"],"practice":false,"helpersNeeded":{"boss":1}}')$$);

select pg_temp.x('create','{"groupId":"10000000-0000-4000-8000-000000000001","examId":"90000000-0000-4000-8000-000000000001","title":"Herbstprüfung","examDate":"2027-05-01","location":"Clubgelände","examKinds":["igp","bh","fh"],"judge":"Richter:in A","entryDeadline":"2027-04-15","maxStarters":2,"officialUrl":"https://www.tkgs.ch/de/pruefungswesen","practice":false,"helpersNeeded":{"layer":2,"decoy":1,"catering":0}}');
select pg_temp.ok('gleiche Anfrage erneut = dieselbe Prüfung',
 (select pg_temp.x('create','{"groupId":"10000000-0000-4000-8000-000000000001","examId":"90000000-0000-4000-8000-000000000001","title":"Herbstprüfung","examDate":"2027-05-01","location":"Clubgelände","examKinds":["igp","bh","fh"],"judge":"Richter:in A","entryDeadline":"2027-04-15","maxStarters":2,"officialUrl":"https://www.tkgs.ch/de/pruefungswesen","practice":false,"helpersNeeded":{"layer":2,"decoy":1,"catering":0}}')->'exam'->>'examId') = '90000000-0000-4000-8000-000000000001');
select pg_temp.fails('andere Anfrage mit gleicher ID = Konflikt','GROUP_CONFLICT',
 $$select pg_temp.x('create','{"groupId":"10000000-0000-4000-8000-000000000001","examId":"90000000-0000-4000-8000-000000000001","title":"Anders","examDate":"2027-05-01","examKinds":["bh"],"practice":false}')$$);
select pg_temp.ok('Arten sortiert, Helferbedarf ohne Nullwerte',
 (select e->'examKinds' = '["bh","fh","igp"]'::jsonb and e->'helpersNeeded' = '{"layer":2,"decoy":1}'::jsonb and e->>'status'='draft'
  from (select pg_temp.x('get','{"examId":"90000000-0000-4000-8000-000000000001"}')->'exam' e) y));

-- Entwurf: Mitglieder sehen ihn nicht und können sich nicht anmelden
select pg_temp.as_user('b2222222-2222-4222-8222-222222222222');
select pg_temp.ok('Entwurf nicht in der Liste der Mitglieder',
 (select jsonb_array_length(r->'exams') = 0 and (r->>'canPlan')::boolean = false from (select pg_temp.x('list','{"groupId":"10000000-0000-4000-8000-000000000001"}') r) y));
select pg_temp.fails('Entwurf nicht abrufbar','GROUP_UNAVAILABLE', $$select pg_temp.x('get','{"examId":"90000000-0000-4000-8000-000000000001"}')$$);
select pg_temp.fails('Mitglied kann nicht veröffentlichen','GROUP_UNAVAILABLE', $$select pg_temp.x('publish','{"examId":"90000000-0000-4000-8000-000000000001"}')$$);
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.x('publish','{"examId":"90000000-0000-4000-8000-000000000001"}');
select pg_temp.ok('Veröffentlichen ist wiederholbar',
 (select pg_temp.x('publish','{"examId":"90000000-0000-4000-8000-000000000001"}')->'exam'->>'status') = 'published');

-- «Ich starte»
select pg_temp.as_user('b2222222-2222-4222-8222-222222222222');
select pg_temp.ok('veröffentlicht: Mitglied sieht die Prüfung',
 (select pg_temp.x('list','{"groupId":"10000000-0000-4000-8000-000000000001"}')->'exams'->0->>'examId') = '90000000-0000-4000-8000-000000000001');
select pg_temp.fails('nie mit fremdem Hund','GROUP_UNAVAILABLE',
 $$select pg_temp.x('enter','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000009","dogId":"c0000000-0000-4000-8000-0000000000c1","examType":"bh"}')$$);
select pg_temp.fails('nur ausgeschriebene Prüfungsart','GROUP_INVALID_REQUEST',
 $$select pg_temp.x('enter','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000009","dogId":"b0000000-0000-4000-8000-0000000000b1","examType":"agility"}')$$);
select pg_temp.x('enter','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000001","dogId":"b0000000-0000-4000-8000-0000000000b1","examType":"igp","examLevel":"IGP 1"}');
select pg_temp.ok('Anmeldung sichtbar mit Hund und Stand «interest»',
 (select e->'dog'->>'name'='Luna' and e->>'state'='interest' and e->>'handlerName'='Bea' and e->>'examLevel'='IGP 1'
  from (select pg_temp.x('get','{"examId":"90000000-0000-4000-8000-000000000001"}')->'exam'->'entries'->0 e) y));
select pg_temp.ok('Ich starte ist wiederholbar (gleiche Zeile)',
 (select jsonb_array_length(pg_temp.x('enter','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000001","dogId":"b0000000-0000-4000-8000-0000000000b1","examType":"igp","examLevel":"IGP 1","state":"registered"}')->'exam'->'entries')) = 1);
select pg_temp.fails('derselbe Hund nicht doppelt','GROUP_CONFLICT',
 $$select pg_temp.x('enter','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000008","dogId":"b0000000-0000-4000-8000-0000000000b1","examType":"bh"}')$$);
select pg_temp.as_user('c3333333-3333-4333-8333-333333333333');
select pg_temp.fails('fremde Anmeldungs-ID nicht übernehmbar','GROUP_UNAVAILABLE',
 $$select pg_temp.x('enter','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000001","dogId":"c0000000-0000-4000-8000-0000000000c1","examType":"bh"}')$$);
select pg_temp.x('enter','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000002","dogId":"c0000000-0000-4000-8000-0000000000c1","examType":"bh"}');
select pg_temp.as_user('b2222222-2222-4222-8222-222222222222');
select pg_temp.fails('Startplätze voll','GROUP_LIMIT',
 $$select pg_temp.x('enter','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000003","dogId":"b0000000-0000-4000-8000-0000000000b2","examType":"bh"}')$$);
select pg_temp.fails('fremde Anmeldung nicht zurückziehen','GROUP_UNAVAILABLE',
 $$select pg_temp.x('withdraw','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000002"}')$$);
select pg_temp.fails('fremden Stand nicht setzen','GROUP_UNAVAILABLE',
 $$select pg_temp.x('set_state','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000002","state":"confirmed"}')$$);
select pg_temp.x('withdraw','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000001"}');
reset role;
select pg_temp.ok('Zurückziehen löscht nicht', exists(select 1 from public.training_private_exam_entries where id='a1000000-0000-4000-8000-000000000001' and withdrawn_at is not null));
set local role authenticated;
select pg_temp.x('enter','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000003","dogId":"b0000000-0000-4000-8000-0000000000b2","examType":"bh"}');
select pg_temp.fails('wieder voll: alte Anmeldung nicht reaktivierbar','GROUP_LIMIT',
 $$select pg_temp.x('enter','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000001","dogId":"b0000000-0000-4000-8000-0000000000b1","examType":"igp"}')$$);

-- Leitung: Stand setzen, Änderungen mit Rücksicht auf Anmeldungen
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.ok('Leitung setzt Stand',
 (select pg_temp.x('set_state','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000002","state":"confirmed"}')->'exam'->'entries'->0->>'state') = 'confirmed');
select pg_temp.fails('ungültiger Stand','GROUP_INVALID_REQUEST',
 $$select pg_temp.x('set_state','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000002","state":"passed"}')$$);
select pg_temp.fails('Art mit Anmeldung nicht entfernbar','GROUP_CONFLICT',
 $$select pg_temp.x('update','{"examId":"90000000-0000-4000-8000-000000000001","title":"Herbstprüfung","examDate":"2027-05-01","examKinds":["igp"],"practice":false}')$$);
select pg_temp.fails('Plätze nicht unter Anmeldungen','GROUP_CONFLICT',
 $$select pg_temp.x('update','{"examId":"90000000-0000-4000-8000-000000000001","title":"Herbstprüfung","examDate":"2027-05-01","examKinds":["igp","bh"],"maxStarters":1,"practice":false}')$$);
select pg_temp.ok('Änderung mit gültigen Werten',
 (select e->>'title'='Herbstprüfung 2027' and (e->>'maxStarters')::int=4 and e->'judge'='null'::jsonb
  from (select pg_temp.x('update','{"examId":"90000000-0000-4000-8000-000000000001","title":"Herbstprüfung 2027","examDate":"2027-05-01","examKinds":["igp","bh"],"maxStarters":4,"practice":false}')->'exam' e) y));

-- Helfer:innen
select pg_temp.as_user('c3333333-3333-4333-8333-333333333333');
select pg_temp.x('help','{"examId":"90000000-0000-4000-8000-000000000001","helperId":"b1000000-0000-4000-8000-000000000001","role":"layer","on":true}');
select pg_temp.ok('Helfer:in eingetragen, wiederholbar',
 (select jsonb_array_length(pg_temp.x('help','{"examId":"90000000-0000-4000-8000-000000000001","helperId":"b1000000-0000-4000-8000-000000000001","role":"layer","on":true}')->'exam'->'helpers')) = 1);
select pg_temp.fails('gleiche Rolle nicht doppelt','GROUP_CONFLICT',
 $$select pg_temp.x('help','{"examId":"90000000-0000-4000-8000-000000000001","helperId":"b1000000-0000-4000-8000-000000000002","role":"layer","on":true}')$$);
select pg_temp.as_user('b2222222-2222-4222-8222-222222222222');
select pg_temp.fails('fremden Helfereintrag nicht austragen','GROUP_UNAVAILABLE',
 $$select pg_temp.x('help','{"examId":"90000000-0000-4000-8000-000000000001","helperId":"b1000000-0000-4000-8000-000000000001","role":"layer","on":false}')$$);
select pg_temp.as_user('c3333333-3333-4333-8333-333333333333');
select pg_temp.ok('austragen behält Zeile',
 (select jsonb_array_length(pg_temp.x('help','{"examId":"90000000-0000-4000-8000-000000000001","helperId":"b1000000-0000-4000-8000-000000000001","role":"layer","on":false}')->'exam'->'helpers')) = 0);
select pg_temp.x('help','{"examId":"90000000-0000-4000-8000-000000000001","helperId":"b1000000-0000-4000-8000-000000000001","role":"layer","on":true}');

-- Ehemaliges Mitglied: sieht nichts mehr, Name und Hund verschwinden für die anderen
reset role;
create temporary table qa_carl as select epoch from public.training_private_members
 where group_id='10000000-0000-4000-8000-000000000001' and user_id='c3333333-3333-4333-8333-333333333333';
grant select on qa_carl to authenticated;
set local role authenticated;
select pg_temp.as_user('c3333333-3333-4333-8333-333333333333');
select pg_temp.g('leave', jsonb_build_object('groupId','10000000-0000-4000-8000-000000000001','membershipId',(select epoch from qa_carl)));
select pg_temp.fails('ehemaliges Mitglied sieht nichts mehr','GROUP_UNAVAILABLE', $$select pg_temp.x('get','{"examId":"90000000-0000-4000-8000-000000000001"}')$$);
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.ok('ehemaliges Mitglied: kein Name, kein Hund; Zeile bleibt',
 (select e->'handlerName'='null'::jsonb and e->'dog'='null'::jsonb
  from (select pg_temp.x('get','{"examId":"90000000-0000-4000-8000-000000000001"}')->'exam'->'entries'->0 e) y));

-- Abschluss, Absage, Abo
select pg_temp.x('finish','{"examId":"90000000-0000-4000-8000-000000000001"}');
select pg_temp.as_user('b2222222-2222-4222-8222-222222222222');
select pg_temp.fails('abgeschlossen: keine neue Anmeldung','GROUP_CONFLICT',
 $$select pg_temp.x('enter','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000001","dogId":"b0000000-0000-4000-8000-0000000000b1","examType":"igp"}')$$);
select pg_temp.fails('abgeschlossen: kein Zurückziehen','GROUP_CONFLICT',
 $$select pg_temp.x('withdraw','{"examId":"90000000-0000-4000-8000-000000000001","entryId":"a1000000-0000-4000-8000-000000000003"}')$$);
select pg_temp.as_user('a1111111-1111-4111-8111-111111111111');
select pg_temp.fails('abgeschlossen nicht absagbar','GROUP_CONFLICT', $$select pg_temp.x('cancel','{"examId":"90000000-0000-4000-8000-000000000001"}')$$);
select pg_temp.fails('unbekannte Schlüssel werden abgelehnt','GROUP_INVALID_REQUEST', $$select pg_temp.x('publish','{"examId":"90000000-0000-4000-8000-000000000001","x":1}')$$);
select pg_temp.x('create','{"groupId":"10000000-0000-4000-8000-000000000001","examId":"90000000-0000-4000-8000-000000000002","title":"Probeprüfung","examDate":"2027-03-01","examKinds":["bh"],"practice":true}');
select pg_temp.ok('Absage bleibt im Verlauf',
 (select pg_temp.x('cancel','{"examId":"90000000-0000-4000-8000-000000000002"}')->'exam'->>'status') = 'cancelled');
reset role;
create or replace function public.subscription_verified_initiator_v1() returns boolean language sql stable as $$ select false $$;
set local role authenticated;
select pg_temp.fails('ohne Abo keine neue Prüfung','TRACKING_ACTIVE_REQUIRED',
 $$select pg_temp.x('create','{"groupId":"10000000-0000-4000-8000-000000000001","examId":"90000000-0000-4000-8000-000000000003","title":"X","examDate":"2027-06-01","examKinds":["bh"],"practice":false}')$$);

-- Gelöschter Hund / Konto
reset role;
delete from public.dogs where id='b0000000-0000-4000-8000-0000000000b2';
select pg_temp.ok('gelöschter Hund: Bezug und Epoche geleert, Anmeldung bleibt',
 (select dog_id is null and dog_epoch is null from public.training_private_exam_entries where id='a1000000-0000-4000-8000-000000000003'));
delete from public.dogs where owner_id='b2222222-2222-4222-8222-222222222222';
delete from auth.users where id='b2222222-2222-4222-8222-222222222222';
select pg_temp.ok('Konto gelöscht: eigene Anmeldungen weg, Prüfung bleibt',
 exists(select 1 from public.training_private_exams where id='90000000-0000-4000-8000-000000000001')
 and not exists(select 1 from public.training_private_exam_entries where handler_id='b2222222-2222-4222-8222-222222222222'));

select count(*) as passed_assertions from qa_assertions;
rollback;
