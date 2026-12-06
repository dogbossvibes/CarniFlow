-- LOCAL ONLY: local Docker/Unix socket. All fixtures roll back.
-- Verifies 20261215130000_umfrage_groups.sql (Terminumfrage an Gruppen, Frist, Festlegen, Warteliste).
\set ON_ERROR_STOP on
begin;
do $$ begin if inet_server_addr() is not null then raise exception 'Local Unix socket required'; end if; end $$;
create temporary table qa_assertions(label text);
grant all on qa_assertions to authenticated, anon;
create temporary table qa_json(k text primary key, v jsonb);
grant all on qa_json to authenticated;
create function pg_temp.ok(label text, condition boolean) returns void language plpgsql as $$
begin
 if condition is distinct from true then raise exception 'UMFRAGE GROUPS FAIL: %',label; end if;
 insert into qa_assertions values(label);
end $$;
create function pg_temp.as_user(p uuid) returns void language sql as $$
 select set_config('request.jwt.claim.sub', p::text, true), set_config('request.jwt.claims', json_build_object('sub',p,'role','authenticated')::text, true);
$$;

-- LEA Trainerin: leitet A (Anna, Ben, Carla), Trainerin in B (Leitung Otto; Ben, Dora). Kundin Kim (verbunden, ohne Gruppe).
-- ZOE fremd. Gruppe C gehört Zoe (Lea dort nicht Leitung).
insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,is_sso_user,is_anonymous)
select u, 'authenticated','authenticated', 'ug-'||n||'@local.test', now(),'{}','{}',now(),now(),false,false
from (values
 ('10000000-0000-0000-0000-0000000ab101'::uuid,'lea'),('20000000-0000-0000-0000-0000000ab102','anna'),
 ('30000000-0000-0000-0000-0000000ab103','ben'),('40000000-0000-0000-0000-0000000ab104','carla'),
 ('50000000-0000-0000-0000-0000000ab105','dora'),('60000000-0000-0000-0000-0000000ab106','otto'),
 ('70000000-0000-0000-0000-0000000ab107','kim'),('80000000-0000-0000-0000-0000000ab108','zoe')) t(u,n);
insert into public.profiles(id,full_name,username,role,push_token,locale)
select id, initcap(split_part(email,'-',2)) || ' Test', 'ug'||split_part(split_part(email,'-',2),'@',1), 'user', 'tok', 'de-CH'
from auth.users where email like 'ug-%';
update public.profiles set full_name = split_part(full_name,'@',1) where id in (select id from auth.users where email like 'ug-%');
insert into public.training_private_groups(id,owner_id,title,create_request) values
 ('9d000000-0000-0000-0000-00000000ab1a','10000000-0000-0000-0000-0000000ab101','Welpen','{}'),
 ('9d000000-0000-0000-0000-00000000ab1b','60000000-0000-0000-0000-0000000ab106','Fährte','{}'),
 ('9d000000-0000-0000-0000-00000000ab1c','80000000-0000-0000-0000-0000000ab108','Fremd','{}');
insert into public.training_private_members(group_id,user_id,epoch,display_name,role,is_trainer) values
 ('9d000000-0000-0000-0000-00000000ab1a','10000000-0000-0000-0000-0000000ab101',gen_random_uuid(),'Lea','member',false),
 ('9d000000-0000-0000-0000-00000000ab1a','20000000-0000-0000-0000-0000000ab102',gen_random_uuid(),'Anna','member',false),
 ('9d000000-0000-0000-0000-00000000ab1a','30000000-0000-0000-0000-0000000ab103',gen_random_uuid(),'Ben','member',false),
 ('9d000000-0000-0000-0000-00000000ab1a','40000000-0000-0000-0000-0000000ab104',gen_random_uuid(),'Carla','member',false),
 ('9d000000-0000-0000-0000-00000000ab1b','60000000-0000-0000-0000-0000000ab106',gen_random_uuid(),'Otto','member',false),
 ('9d000000-0000-0000-0000-00000000ab1b','10000000-0000-0000-0000-0000000ab101',gen_random_uuid(),'Lea','member',true),
 ('9d000000-0000-0000-0000-00000000ab1b','30000000-0000-0000-0000-0000000ab103',gen_random_uuid(),'Ben B.','member',false),
 ('9d000000-0000-0000-0000-00000000ab1b','50000000-0000-0000-0000-0000000ab105',gen_random_uuid(),'Dora','member',false),
 ('9d000000-0000-0000-0000-00000000ab1c','80000000-0000-0000-0000-0000000ab108',gen_random_uuid(),'Zoe','member',false),
 ('9d000000-0000-0000-0000-00000000ab1c','40000000-0000-0000-0000-0000000ab104',gen_random_uuid(),'Carla','member',false);
insert into public.connections(owner_user_id,connected_user_id,status,connection_type) values
 ('70000000-0000-0000-0000-0000000ab107','10000000-0000-0000-0000-0000000ab101','accepted','trainer_client');

-- Supabase vergibt Tabellenrechte an authenticated per Standard; RLS entscheidet.
grant select, insert, update, delete on public.trainer_umfragen, public.umfrage_termine, public.umfrage_antworten, public.umfrage_einladungen to authenticated;

-- Altbestand: alte Umfrage bleibt lesbar und unverändert.
insert into public.trainer_umfragen(id,trainer_id,trainer_name,training_arten,status) values
 ('ab000000-0000-0000-0000-0000000000a1','10000000-0000-0000-0000-0000000ab101','Lea',array['IGP'],'offen');
select pg_temp.ok('old poll keeps defaults', (select titel is null and not namen_sichtbar and not erinnerung and festgelegt_termin_id is null
  from public.trainer_umfragen where id = 'ab000000-0000-0000-0000-0000000000a1'));

set local role authenticated;
select pg_temp.as_user('10000000-0000-0000-0000-0000000ab101');
select pg_temp.ok('invalid: no dates', public.umfrage_create_v2('{"titel":"X","termine":[],"group_ids":[]}')->>'error' = 'invalid');
select pg_temp.ok('invalid: deadline in past', public.umfrage_create_v2(jsonb_build_object('titel','X','antwort_bis',now()-interval '1 day',
  'termine',jsonb_build_array(jsonb_build_object('datum','2027-01-09','von','09:00')),'group_ids',jsonb_build_array('9d000000-0000-0000-0000-00000000ab1a')))->>'error' = 'invalid');
select pg_temp.ok('invalid: bad date', public.umfrage_create_v2(jsonb_build_object('titel','X',
  'termine',jsonb_build_array(jsonb_build_object('datum','2027-13-45','von','09:00')),'group_ids',jsonb_build_array('9d000000-0000-0000-0000-00000000ab1a')))->>'error' = 'invalid');
select pg_temp.ok('no recipients: only foreign group', public.umfrage_create_v2(jsonb_build_object('titel','X',
  'termine',jsonb_build_array(jsonb_build_object('datum','2027-01-09','von','09:00')),'group_ids',jsonb_build_array('9d000000-0000-0000-0000-00000000ab1c')))->>'error' = 'no_recipients');
reset role;
select pg_temp.ok('refused polls leave nothing behind', (select count(*) = 1 from public.trainer_umfragen where trainer_id = '10000000-0000-0000-0000-0000000ab101'));
set local role authenticated;
select pg_temp.as_user('10000000-0000-0000-0000-0000000ab101');

-- Lea lädt A + B + Fremdgruppe C + Kim + Zoe (nicht verbunden) ein; 2 Plätze, Namen sichtbar.
insert into qa_json select 'create', public.umfrage_create_v2(jsonb_build_object(
  'titel','Seminar Fährte','arten',jsonb_build_array('Fährte'),'notiz','Bitte Leine mitnehmen',
  'antwort_bis', now() + interval '3 days', 'plaetze', 2, 'namen_sichtbar', true, 'erinnerung', true,
  'termine', jsonb_build_array(jsonb_build_object('datum','2027-01-09','von','09:00','bis','12:00','ort','Waldparkplatz'),
                               jsonb_build_object('datum','2027-01-10','von','09:00','bis','12:00','ort','Waldparkplatz')),
  'group_ids', jsonb_build_array('9d000000-0000-0000-0000-00000000ab1a','9d000000-0000-0000-0000-00000000ab1b','9d000000-0000-0000-0000-00000000ab1c'),
  'user_ids', jsonb_build_array('70000000-0000-0000-0000-0000000ab107','80000000-0000-0000-0000-0000000ab108','30000000-0000-0000-0000-0000000ab103')));
select pg_temp.ok('created, foreign group skipped',
  (select v ? 'umfrage_id' and v->'skipped_groups' = '["9d000000-0000-0000-0000-00000000ab1c"]'::jsonb from qa_json where k='create'));
-- Eingeladen: Anna, Ben (einmal, obwohl A+B+einzeln), Carla, Otto, Dora, Kim = 6. Nicht: Lea, Zoe.
select pg_temp.ok('6 invited once each, not self, not unconnected', (select (v->>'invited')::int = 6 from qa_json where k='create'));
reset role;
select pg_temp.ok('no duplicate invitation', (select count(*) = count(distinct user_id) from public.umfrage_einladungen
  where umfrage_id = (select (v->>'umfrage_id')::uuid from qa_json where k='create')));
set local role authenticated;

create temporary view qa_u as select (v->>'umfrage_id')::uuid id from qa_json where k='create';
grant select on qa_u to authenticated;

-- Trainer-Sicht
select pg_temp.as_user('10000000-0000-0000-0000-0000000ab101');
insert into qa_json select 'tr0', public.umfrage_results((select id from qa_u));
select pg_temp.ok('trainer sees 2 dates, 2 groups, 6 people with groups',
  (select jsonb_array_length(v->'termine') = 2 and jsonb_array_length(v->'groups') = 2 and jsonb_array_length(v->'people') = 6
     and (v->>'is_trainer')::boolean and not (v->>'can_answer')::boolean from qa_json where k='tr0'));
select pg_temp.ok('ben in both groups',
  (select jsonb_array_length(p->'group_ids') = 2 from qa_json, jsonb_array_elements(v->'people') p where k='tr0' and p->>'user_id' = '30000000-0000-0000-0000-0000000ab103'));

-- Antworten (über die bestehende Tabelle, wie die App)
select pg_temp.as_user('20000000-0000-0000-0000-0000000ab102');
insert into public.umfrage_antworten(termin_id, umfrage_id, user_id, antwort)
select t.id, t.umfrage_id, auth.uid(), case when t.datum = '2027-01-09' then 'ja' else 'nein' end
from public.umfrage_termine t where t.umfrage_id = (select id from qa_u);
select pg_temp.as_user('30000000-0000-0000-0000-0000000ab103');
insert into public.umfrage_antworten(termin_id, umfrage_id, user_id, antwort)
select t.id, t.umfrage_id, auth.uid(), 'ja' from public.umfrage_termine t where t.umfrage_id = (select id from qa_u);
select pg_temp.as_user('50000000-0000-0000-0000-0000000ab105');
insert into public.umfrage_antworten(termin_id, umfrage_id, user_id, antwort)
select t.id, t.umfrage_id, auth.uid(), 'ja' from public.umfrage_termine t where t.umfrage_id = (select id from qa_u) and t.datum = '2027-01-09';
select pg_temp.as_user('70000000-0000-0000-0000-0000000ab107');
insert into public.umfrage_antworten(termin_id, umfrage_id, user_id, antwort)
select t.id, t.umfrage_id, auth.uid(), 'evtl' from public.umfrage_termine t where t.umfrage_id = (select id from qa_u) and t.datum = '2027-01-09';

-- Rohdaten: Kim sieht nur eigene Antworten.
select pg_temp.ok('invitee reads only own raw answers', (select count(*) = 1 and bool_and(user_id = auth.uid()) from public.umfrage_antworten where umfrage_id = (select id from qa_u)));
-- Zoe fremd: keine Übersicht, keine Antwort möglich.
select pg_temp.as_user('80000000-0000-0000-0000-0000000ab108');
select pg_temp.ok('outsider gets no results', public.umfrage_results((select id from qa_u)) is null);

-- Anna (nur Gruppe A): Zahlen für alle, Namen nur aus Gruppe A (Ben, Carla), nicht Dora/Otto (nur B) und nicht Kim.
select pg_temp.as_user('20000000-0000-0000-0000-0000000ab102');
insert into qa_json select 'anna', public.umfrage_results((select id from qa_u));
select pg_temp.ok('counts include everyone (sa: anna, ben, dora ja; kim evtl)',
  (select (t->>'ja')::int = 3 and (t->>'evtl')::int = 1 from qa_json, jsonb_array_elements(v->'termine') t where k='anna' and t->>'datum' = '2027-01-09'));
select pg_temp.ok('anna sees names only from shared group',
  (select array_agg(p->>'name' order by p->>'name') = array['Ben','Carla'] from qa_json, jsonb_array_elements(v->'people') p where k='anna'));
select pg_temp.ok('invitee gets no group list and no group ids',
  (select (select v->'groups' from qa_json where k='anna') = '[]'::jsonb and bool_and(p->'group_ids' = '[]'::jsonb) from qa_json, jsonb_array_elements(v->'people') p where k='anna'));
select pg_temp.ok('anna can answer, own answers listed', (select (v->>'can_answer')::boolean and jsonb_typeof(v->'mine') = 'object'
  and (select count(*) from jsonb_object_keys((select v->'mine' from qa_json where k='anna'))) = 2 from qa_json where k='anna'));
-- Kim (ohne Gruppe): keine Namen.
select pg_temp.as_user('70000000-0000-0000-0000-0000000ab107');
select pg_temp.ok('single client sees no names', jsonb_array_length(public.umfrage_results((select id from qa_u))->'people') = 0);

-- Erinnern
select pg_temp.as_user('20000000-0000-0000-0000-0000000ab102');
select pg_temp.ok('invitee cannot remind', public.umfrage_erinnern((select id from qa_u))->>'error' = 'no_access');
select pg_temp.as_user('10000000-0000-0000-0000-0000000ab101');
reset role; delete from public.group_notify_outbox; set local role authenticated;
select pg_temp.as_user('10000000-0000-0000-0000-0000000ab101');
select pg_temp.ok('remind reaches 2 without answer (carla, otto)', (public.umfrage_erinnern((select id from qa_u))->>'reminded')::int = 2);
select pg_temp.ok('second reminder too soon', public.umfrage_erinnern((select id from qa_u))->>'error' = 'too_soon');
reset role;
select pg_temp.ok('reminder pushes with umfrage link',
  (select count(*) = 2 and bool_and(kind = 'umfrage' and data->>'type' = 'umfrage' and data->>'umfrage_id' = (select id from qa_u)::text)
   from public.group_notify_outbox));
delete from public.group_notify_outbox;
set local role authenticated;

-- Festlegen: nur Trainerin
select pg_temp.as_user('20000000-0000-0000-0000-0000000ab102');
select pg_temp.ok('invitee cannot fix date', public.umfrage_festlegen((select id from qa_u),
  (select t.id from public.umfrage_termine t where t.umfrage_id = (select id from qa_u) and t.datum = '2027-01-09'))->>'error' = 'no_access');
select pg_temp.as_user('10000000-0000-0000-0000-0000000ab101');
insert into qa_json select 'fix', public.umfrage_festlegen((select id from qa_u),
  (select t.id from public.umfrage_termine t where t.umfrage_id = (select id from qa_u) and t.datum = '2027-01-09'));
select pg_temp.ok('2 seats, 1 waiting (anna, ben in; dora waits)',
  (select (v->>'zugesagt')::int = 2 and (v->>'warteliste')::int = 1 from qa_json where k='fix'));
select pg_temp.ok('cannot fix twice', public.umfrage_festlegen((select id from qa_u),
  (select t.id from public.umfrage_termine t where t.umfrage_id = (select id from qa_u) and t.datum = '2027-01-10'))->>'error' = 'already');
reset role;
select pg_temp.ok('everyone invited is told (6), with status text',
  (select count(*) = 6 and bool_or(body like '%Du bist dabei.%') and bool_or(body like '%Warteliste%') from public.group_notify_outbox where kind = 'umfrage'));
select pg_temp.ok('poll closed', (select status = 'abgeschlossen' and festgelegt_at is not null from public.trainer_umfragen where id = (select id from qa_u)));
delete from public.group_notify_outbox;
set local role authenticated;

-- Nach dem Festlegen keine Antworten mehr ändern.
select pg_temp.as_user('40000000-0000-0000-0000-0000000ab104');
do $$ declare blocked boolean := false; begin
  begin
    insert into public.umfrage_antworten(termin_id, umfrage_id, user_id, antwort)
    select t.id, t.umfrage_id, auth.uid(), 'ja' from public.umfrage_termine t where t.umfrage_id = (select id from qa_u) limit 1;
  exception when insufficient_privilege then blocked := true; end;
  perform pg_temp.ok('no answers after fixing', blocked);
end $$;
-- Carla sagt nachträglich zu: Plätze voll → Warteliste hinter Dora.
select pg_temp.ok('late yes goes to waiting list', public.umfrage_teilnahme_setzen((select id from qa_u), true)->>'status' = 'warteliste');

-- Ben sagt ab → Dora rückt nach (nicht Carla), bekommt Push.
select pg_temp.as_user('30000000-0000-0000-0000-0000000ab103');
select pg_temp.ok('ben cancels', public.umfrage_teilnahme_setzen((select id from qa_u), false)->>'status' = 'abgesagt');
reset role;
select pg_temp.ok('dora moved up, carla still waiting',
  (select bool_and(case user_id when '50000000-0000-0000-0000-0000000ab105' then status = 'zugesagt'
                                  when '40000000-0000-0000-0000-0000000ab104' then status = 'warteliste' else true end)
   from public.umfrage_teilnahme where umfrage_id = (select id from qa_u)));
select pg_temp.ok('push only to dora', (select array_agg(user_id)::text from public.group_notify_outbox where kind = 'umfrage')
  = array['50000000-0000-0000-0000-0000000ab105']::uuid[]::text);
set local role authenticated;
select pg_temp.as_user('50000000-0000-0000-0000-0000000ab105');
select pg_temp.ok('dora sees her status', public.umfrage_results((select id from qa_u))->>'my_teilnahme' = 'zugesagt');
select pg_temp.as_user('10000000-0000-0000-0000-0000000ab101');
select pg_temp.ok('trainer sees teilnahme counts and per person',
  (select (x->'teilnahme'->>'zugesagt')::int = 2 and (x->'teilnahme'->>'warteliste')::int = 1
     and exists (select 1 from jsonb_array_elements(x->'people') p where p->>'teilnahme' = 'abgesagt')
   from (select public.umfrage_results((select id from qa_u)) x) y));

-- Automatische Erinnerung 24 h vor Frist
reset role;
insert into public.trainer_umfragen(id,trainer_id,trainer_name,training_arten,status,titel,antwort_bis,erinnerung) values
 ('ab000000-0000-0000-0000-0000000000a2','10000000-0000-0000-0000-0000000ab101','Lea',array['IGP'],'offen','Bald',now()+interval '5 hours',true),
 ('ab000000-0000-0000-0000-0000000000a3','10000000-0000-0000-0000-0000000ab101','Lea',array['IGP'],'offen','Später',now()+interval '3 days',true);
insert into public.umfrage_einladungen(umfrage_id,user_id) values
 ('ab000000-0000-0000-0000-0000000000a2','20000000-0000-0000-0000-0000000ab102'),
 ('ab000000-0000-0000-0000-0000000000a3','20000000-0000-0000-0000-0000000ab102');
delete from public.group_notify_outbox;
select pg_temp.ok('auto reminder only for poll ending within 24h', public.umfrage_auto_erinnern() = 1);
select pg_temp.ok('auto reminder only once', public.umfrage_auto_erinnern() = 0);
select pg_temp.ok('auto reminder text', (select body like 'Morgen endet die Frist.%' from public.group_notify_outbox where kind = 'umfrage'));

-- Ältere App: Antwort auf alte Umfrage ohne neue Felder geht weiter.
insert into public.umfrage_termine(id,umfrage_id,datum,uhrzeit_von,uhrzeit_bis) values
 ('ab000000-0000-0000-0000-0000000000b1','ab000000-0000-0000-0000-0000000000a1','2027-02-01','10:00','11:00');
insert into public.umfrage_einladungen(umfrage_id,user_id) values ('ab000000-0000-0000-0000-0000000000a1','70000000-0000-0000-0000-0000000ab107');
set local role authenticated;
select pg_temp.as_user('70000000-0000-0000-0000-0000000ab107');
insert into public.umfrage_antworten(termin_id, umfrage_id, user_id, antwort) values
 ('ab000000-0000-0000-0000-0000000000b1','ab000000-0000-0000-0000-0000000000a1',auth.uid(),'ja');
select pg_temp.ok('old poll still answerable', (select count(*) = 1 from public.umfrage_antworten where umfrage_id = 'ab000000-0000-0000-0000-0000000000a1'));
select pg_temp.ok('old poll results via rpc', (select (t->>'ja')::int = 1 from jsonb_array_elements(public.umfrage_results('ab000000-0000-0000-0000-0000000000a1')->'termine') t));

reset role;
select 'UMFRAGE_GROUPS|PASS|assertions=' || count(*) from qa_assertions;
rollback;
