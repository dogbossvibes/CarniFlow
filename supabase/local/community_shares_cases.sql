-- LOCAL ONLY: local Docker/Unix socket. All fixtures roll back.
-- Verifies 20261210130000_community_shares.sql (Spec 7, PR A1: Fortschritt
-- teilen). Setzt 20261210120000_community_foundation.sql (G1) voraus.
-- Alle Namen sind erfunden.
\set ON_ERROR_STOP on
begin;
do $$ begin if inet_server_addr() is not null then raise exception 'Local Unix socket required'; end if; end $$;
create temporary table qa_assertions(label text);
grant all on qa_assertions to authenticated, anon;
create temporary table qa_ids(k text primary key, v uuid);
grant all on qa_ids to authenticated;
create function pg_temp.ok(label text, condition boolean) returns void language plpgsql as $$
begin
 if condition is distinct from true then raise exception 'COMMUNITY SHARES FAIL: %',label; end if;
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

-- ANNA (teilt), BEN (Kontakt), CARA (Gruppenmitglied), DORA (fremd),
-- EMIL (Kontakt, blockiert Anna), LIA (Leitung), XENIA (Gruppe verlassen),
-- FINN (Kontakt angefragt, nicht bestätigt).
insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,is_sso_user,is_anonymous)
select u, 'authenticated','authenticated', 'cs-'||n||'@local.test', now(),'{}','{}',now(),now(),false,false
from (values
 ('a1111111-1111-1111-1111-1111111c5a01'::uuid,'anna'),('b2222222-2222-2222-2222-2222222c5a02','ben'),
 ('c3333333-3333-3333-3333-3333333c5a03','cara'),('d4444444-4444-4444-4444-4444444c5a04','dora'),
 ('e5555555-5555-5555-5555-5555555c5a05','emil'),('f6666666-6666-6666-6666-6666666c5a06','lia'),
 ('a7777777-7777-7777-7777-7777777c5a07','xenia'),('b8888888-8888-8888-8888-8888888c5a08','finn')) t(u,n);
insert into public.profiles(id,full_name,username,role,push_token,locale) values
 ('a1111111-1111-1111-1111-1111111c5a01','Anna Test','csanna','user','tok-anna','de-CH'),
 ('b2222222-2222-2222-2222-2222222c5a02','Ben Test','csben','user','tok-ben','de-CH'),
 ('c3333333-3333-3333-3333-3333333c5a03','Cara Test','cscara','user',null,'de-CH'),
 ('d4444444-4444-4444-4444-4444444c5a04','Dora Test','csdora','user',null,'de-CH'),
 ('e5555555-5555-5555-5555-5555555c5a05','Emil Test','csemil','user',null,'de-CH'),
 ('f6666666-6666-6666-6666-6666666c5a06','Lia Test','cslia','user','tok-lia','de-CH'),
 ('a7777777-7777-7777-7777-7777777c5a07','Xenia Test','csxenia','user',null,'de-CH'),
 ('b8888888-8888-8888-8888-8888888c5a08','Finn Test','csfinn','user',null,'de-CH');
insert into public.connections(owner_user_id,connected_user_id,status,connection_type) values
 ('a1111111-1111-1111-1111-1111111c5a01','b2222222-2222-2222-2222-2222222c5a02','accepted','contact'),
 ('e5555555-5555-5555-5555-5555555c5a05','a1111111-1111-1111-1111-1111111c5a01','accepted','contact'),
 ('a1111111-1111-1111-1111-1111111c5a01','b8888888-8888-8888-8888-8888888c5a08','pending','contact');
insert into public.contact_blocks(blocker_id,blocked_id) values
 ('e5555555-5555-5555-5555-5555555c5a05','a1111111-1111-1111-1111-1111111c5a01');
insert into public.training_private_groups(id,owner_id,title,create_request) values
 ('9c000000-0000-0000-0000-0000000c5a01','f6666666-6666-6666-6666-6666666c5a06','Fährte Testtag','{}'),
 ('9c000000-0000-0000-0000-0000000c5a02','f6666666-6666-6666-6666-6666666c5a06','Beendete Gruppe','{}');
update public.training_private_groups set ended_at = now() where id = '9c000000-0000-0000-0000-0000000c5a02';
insert into public.training_private_members(group_id,user_id,epoch,display_name,role,left_at) values
 ('9c000000-0000-0000-0000-0000000c5a01','f6666666-6666-6666-6666-6666666c5a06',gen_random_uuid(),'Lia','member',null),
 ('9c000000-0000-0000-0000-0000000c5a01','a1111111-1111-1111-1111-1111111c5a01',gen_random_uuid(),'Anna G.','member',null),
 ('9c000000-0000-0000-0000-0000000c5a01','c3333333-3333-3333-3333-3333333c5a03',gen_random_uuid(),'Cara','member',null),
 ('9c000000-0000-0000-0000-0000000c5a01','a7777777-7777-7777-7777-7777777c5a07',gen_random_uuid(),'Xenia','member',now()),
 ('9c000000-0000-0000-0000-0000000c5a02','a1111111-1111-1111-1111-1111111c5a01',gen_random_uuid(),'Anna G.','member',null);
insert into public.dogs(id,owner_id,name) values
 ('9d000000-0000-0000-0000-0000000c5a01','a1111111-1111-1111-1111-1111111c5a01','Nala');
insert into public.dog_exam_results(owner_id,dog_id,client_local_id,exam_date,exam_type,exam_type_label,exam_level,
  total_points,max_points,rating,passed,location,club,judge,notes) values
 ('a1111111-1111-1111-1111-1111111c5a01','9d000000-0000-0000-0000-0000000c5a01','exam-ok','2026-11-20','igp_fh','IGP-FH','1',
  91,100,'sehr gut',true,'Geheimer Ort','Verein X','Richterin Y','Private Notiz'),
 ('a1111111-1111-1111-1111-1111111c5a01','9d000000-0000-0000-0000-0000000c5a01','exam-fail','2026-11-21','igp_fh','IGP-FH','2',
  40,100,null,false,null,null,null,null);
insert into public.community_word_filter(term) values ('böswort');
-- Ben will die Pfoten-Sammelmitteilung, Anna auch.
insert into public.group_notify_settings(user_id) values
 ('a1111111-1111-1111-1111-1111111c5a01'),('b2222222-2222-2222-2222-2222222c5a02');

-- Startzustand
select pg_temp.ok('Pfoten-Sammelmitteilung standardmässig aus',
  (select bool_and(not share_paws) from public.group_notify_settings
    where user_id in ('a1111111-1111-1111-1111-1111111c5a01','b2222222-2222-2222-2222-2222222c5a02')));
do $$ declare failed boolean := false; begin
  begin insert into public.community_shares(author_id,kind,payload,audience)
        values ('a1111111-1111-1111-1111-1111111c5a01','badge','{"key":"badge:x:1","ort":"Wald"}','contacts');
  exception when check_violation then failed := true; end;
  perform pg_temp.ok('Tabelle lehnt fremde Schlüssel im Inhalt ab (z. B. Ort)', failed);
end $$;
do $$ declare failed boolean := false; begin
  begin insert into public.community_shares(author_id,kind,payload,audience)
        values ('a1111111-1111-1111-1111-1111111c5a01','badge','{"key":"badge:x:1"}','group');
  exception when check_violation then failed := true; end;
  perform pg_temp.ok('Gruppe ohne group_id abgelehnt', failed);
end $$;

set local role authenticated;

select pg_temp.denied('kein direkter Zugriff auf Karten', 'select * from public.community_shares');
select pg_temp.denied('kein direktes Schreiben von Karten',
  $q$insert into public.community_shares(author_id,kind,payload,audience) values (auth.uid(),'badge','{"key":"badge:a:1"}','contacts')$q$);
select pg_temp.denied('kein direkter Zugriff auf Pfoten', 'select * from public.community_share_reactions');
select pg_temp.denied('kein Zugriff auf Wortliste', 'select * from public.community_word_filter');
select pg_temp.denied('Sammelmitteilung nicht aus der App', 'select public.community_share_paws_digest()');
select pg_temp.denied('Hilfsfunktion nicht aus der App', $q$select public.community_text_blocked('x')$q$);

-- ── Anna teilt ──────────────────────────────────────────────────────────────
select pg_temp.as_user('a1111111-1111-1111-1111-1111111c5a01');
select pg_temp.ok('ohne Zielgruppe ungültig',
  public.community_share_create('badge','{"badge_id":"streakWeeks","tier":2,"date":"2026-12-04"}',null)->>'error' = 'invalid');
select pg_temp.ok('Gruppe ohne ID ungültig',
  public.community_share_create('badge','{"badge_id":"streakWeeks","tier":2,"date":"2026-12-04"}','group')->>'error' = 'invalid');
select pg_temp.ok('Stufe 4 ungültig',
  public.community_share_create('badge','{"badge_id":"streakWeeks","tier":4,"date":"2026-12-04"}','contacts')->>'error' = 'invalid');
select pg_temp.ok('Datum in der Zukunft ungültig',
  public.community_share_create('badge','{"badge_id":"streakWeeks","tier":2,"date":"2099-01-01"}','contacts')->>'error' = 'invalid');
select pg_temp.ok('unbekannte Art ungültig',
  public.community_share_create('training','{"badge_id":"x","tier":1,"date":"2026-12-04"}','contacts')->>'error' = 'invalid');
select pg_temp.ok('Text über 280 Zeichen ungültig',
  public.community_share_create('badge','{"badge_id":"streakWeeks","tier":2,"date":"2026-12-04"}','contacts',null,'Nala',repeat('x',281))->>'error' = 'invalid');
select pg_temp.ok('Wortliste: Text wird nicht gespeichert',
  public.community_share_create('badge','{"badge_id":"streakWeeks","tier":2,"date":"2026-12-04"}','contacts',null,'Nala','So ein BÖSWORT!')->>'error' = 'blocked_word');
select pg_temp.ok('Wortliste trifft keine Teilwörter',
  public.community_share_create('badge','{"badge_id":"streakWeeks","tier":2,"date":"2026-12-04"}','contacts',null,'Nala','unböswortlich gut')->>'error' is null);
select pg_temp.ok('gleiches Abzeichen nicht doppelt aktiv',
  public.community_share_create('badge','{"badge_id":"streakWeeks","tier":2,"date":"2026-12-04"}','group','9c000000-0000-0000-0000-0000000c5a01')->>'error' = 'already_shared');
insert into qa_ids select 'badge', id from (select (x->'items'->0->>'id')::uuid id from public.community_share_list('mine') x) t;
select pg_temp.ok('Inhalt der Abzeichenkarte nur erlaubte Felder',
  (select s->'payload' = '{"key":"badge:streakWeeks:2","badge_id":"streakWeeks","tier":2,"date":"2026-12-04"}'::jsonb
     and s->>'dog_name' = 'Nala' and s->>'author_name' = 'Anna Test'
   from (select public.community_share_list('mine')->'items'->0 s) x));

select pg_temp.ok('Gruppe: nicht Mitglied → kein Zugang',
  public.community_share_create('milestone','{"milestone_id":"trainings","count":50,"date":"2026-12-01"}','group','9c000000-0000-0000-0000-0000000c5a09')->>'error' = 'no_access');
select pg_temp.ok('beendete Gruppe → geschlossen',
  public.community_share_create('milestone','{"milestone_id":"trainings","count":50,"date":"2026-12-01"}','group','9c000000-0000-0000-0000-0000000c5a02')->>'error' = 'closed');
select pg_temp.ok('Meilenstein in Gruppe geteilt',
  public.community_share_create('milestone','{"milestone_id":"trainings","count":50,"date":"2026-12-01"}','group','9c000000-0000-0000-0000-0000000c5a01') ? 'share');
insert into qa_ids select 'milestone', (x->'items'->0->>'id')::uuid from public.community_share_list('mine') x;
select pg_temp.ok('Gruppenkarte zeigt Anzeigenamen aus der Gruppe',
  (public.community_share_list('mine')->'items'->0->>'author_name') = 'Anna G.');

-- Prüfung: Server liest das Prüfungsbuch, ohne Ort, Verein, Richterin, Notiz
select pg_temp.ok('nicht bestandene Prüfung nicht teilbar',
  public.community_share_create('exam','{"exam_id":"exam-fail"}','contacts')->>'error' = 'not_found');
select pg_temp.ok('fremde/unbekannte Prüfung nicht teilbar',
  public.community_share_create('exam','{"exam_id":"gibtsnicht"}','contacts')->>'error' = 'not_found');
select pg_temp.ok('Prüfung geteilt (Punkte aus, Standard)',
  public.community_share_create('exam','{"exam_id":"exam-ok","points":100,"location":"x"}','contacts',null,'egal') ? 'share');
insert into qa_ids select 'exam', (x->'items'->0->>'id')::uuid from public.community_share_list('mine') x;
select pg_temp.ok('Prüfungskarte: nur Art, Stufe, Datum; Hundename aus dem Prüfungsbuch',
  (select s->'payload' = '{"key":"exam:exam-ok","exam_type":"igp_fh","exam_label":"IGP-FH","exam_level":"1","date":"2026-11-20"}'::jsonb
     and s->>'dog_name' = 'Nala'
     and position('Geheimer' in s::text) = 0 and position('Richterin' in s::text) = 0
     and position('Verein X' in s::text) = 0 and position('Private' in s::text) = 0
   from (select public.community_share_list('mine')->'items'->0 s) x));
select pg_temp.ok('Prüfung zurückziehen per Schlüssel', public.community_share_withdraw(null,'exam:exam-ok'));
select pg_temp.ok('Prüfung mit Punkten (eigener Schalter)',
  (public.community_share_create('exam','{"exam_id":"exam-ok","show_points":true}','contacts')->'share'->'payload')
   @> '{"points":91,"max_points":100,"rating":"sehr gut"}'::jsonb);
select pg_temp.ok('Prüfung ohne Hundename', (public.community_share_list('mine')->'items'->0->>'dog_name') is null);
delete from qa_ids where k = 'exam';
insert into qa_ids select 'exam', (x->'items'->0->>'id')::uuid from public.community_share_list('mine') x;

-- ── Wer sieht was ───────────────────────────────────────────────────────────
select pg_temp.as_user('b2222222-2222-2222-2222-2222222c5a02');
select pg_temp.ok('Ben (Kontakt) sieht Abzeichen und Prüfung, nicht die Gruppenkarte',
  (select array_agg(i->>'kind' order by i->>'kind') from jsonb_array_elements(public.community_share_list('feed')->'items') i)
   = array['badge','exam']);
select pg_temp.ok('Ben: 2 neue Karten', (public.community_share_list('feed')->>'unseen')::int = 2);
select public.community_share_mark_seen();
select pg_temp.ok('Ben: nach Ansehen 0 neue', (public.community_share_list('feed')->>'unseen')::int = 0);
select pg_temp.ok('Ben: keine Gruppenkarten ohne Mitgliedschaft',
  public.community_share_list('group','9c000000-0000-0000-0000-0000000c5a01') is null);
select pg_temp.ok('Ben gibt Pfote',
  public.community_share_react((select v from qa_ids where k='badge')) = '{"paws":1,"pawed":true}'::jsonb);
select pg_temp.ok('Pfote doppelt zählt einfach',
  (public.community_share_react((select v from qa_ids where k='badge'))->>'paws')::int = 1);
select pg_temp.ok('Ben: keine Pfote auf Gruppenkarte ohne Zugang',
  public.community_share_react((select v from qa_ids where k='milestone'))->>'error' = 'not_found');
select pg_temp.ok('unbekannter Bereich = null', public.community_share_list('public') is null);

select pg_temp.as_user('c3333333-3333-3333-3333-3333333c5a03');
select pg_temp.ok('Cara (Gruppe) sieht nur die Gruppenkarte',
  (select array_agg(i->>'kind') from jsonb_array_elements(public.community_share_list('feed')->'items') i) = array['milestone']);
select pg_temp.ok('Cara: Gruppenliste zeigt die Karte, ohne Ausblenden-Recht',
  (select (l->>'role') = 'member' and jsonb_array_length(l->'items') = 1 and (l->'items'->0->>'can_hide') = 'false'
   from (select public.community_share_list('group','9c000000-0000-0000-0000-0000000c5a01') l) x));
select pg_temp.ok('Cara gibt Pfote auf Gruppenkarte',
  (public.community_share_react((select v from qa_ids where k='milestone'))->>'paws')::int = 1);
select pg_temp.ok('Cara kann Gruppenkarte nicht ausblenden',
  public.community_share_hide((select v from qa_ids where k='milestone')) = false);

select pg_temp.as_user('d4444444-4444-4444-4444-4444444c5a04');
select pg_temp.ok('Dora (fremd) sieht nichts', jsonb_array_length(public.community_share_list('feed')->'items') = 0);
select pg_temp.ok('Dora kann nicht reagieren',
  public.community_share_react((select v from qa_ids where k='badge'))->>'error' = 'not_found');
select pg_temp.ok('Dora kann nicht melden',
  public.community_share_report((select v from qa_ids where k='badge'),'spam') = 'not_allowed');

select pg_temp.as_user('b8888888-8888-8888-8888-8888888c5a08');
select pg_temp.ok('Finn (Anfrage offen) sieht nichts', jsonb_array_length(public.community_share_list('feed')->'items') = 0);

select pg_temp.as_user('e5555555-5555-5555-5555-5555555c5a05');
select pg_temp.ok('Emil hat Anna blockiert: sieht nichts', jsonb_array_length(public.community_share_list('feed')->'items') = 0);

select pg_temp.as_user('a7777777-7777-7777-7777-7777777c5a07');
select pg_temp.ok('Xenia hat die Gruppe verlassen: sieht nichts', jsonb_array_length(public.community_share_list('feed')->'items') = 0);
select pg_temp.ok('Xenia: Gruppenliste kein Zugang', public.community_share_list('group','9c000000-0000-0000-0000-0000000c5a01') is null);

-- ── Leitung ─────────────────────────────────────────────────────────────────
select pg_temp.as_user('f6666666-6666-6666-6666-6666666c5a06');
select pg_temp.ok('Lia (Leitung) darf ausblenden', (public.community_share_list('feed')->'items'->0->>'can_hide') = 'true');
select pg_temp.ok('Lia blendet aus', public.community_share_hide((select v from qa_ids where k='milestone')));
select pg_temp.ok('ausgeblendet: nicht mehr in Lias Neuigkeiten', jsonb_array_length(public.community_share_list('feed')->'items') = 0);
select pg_temp.ok('Leitung sieht ausgeblendete Karte in der Gruppenliste',
  (public.community_share_list('group','9c000000-0000-0000-0000-0000000c5a01')->'items'->0->>'state') = 'hidden');
select pg_temp.as_user('c3333333-3333-3333-3333-3333333c5a03');
select pg_temp.ok('Cara sieht ausgeblendete Karte nicht', jsonb_array_length(public.community_share_list('feed')->'items') = 0);
select pg_temp.ok('Cara kann ausgeblendete Karte nicht mehr pfoten',
  public.community_share_react((select v from qa_ids where k='milestone'))->>'error' = 'not_found');
select pg_temp.as_user('a1111111-1111-1111-1111-1111111c5a01');
select pg_temp.ok('Anna sieht in «Ich teile», dass ihre Karte ausgeblendet ist',
  exists(select 1 from jsonb_array_elements(public.community_share_list('mine')->'items') i
         where i->>'kind' = 'milestone' and i->>'state' = 'hidden'));
select pg_temp.as_user('f6666666-6666-6666-6666-6666666c5a06');
select pg_temp.ok('Lia blendet wieder ein', public.community_share_hide((select v from qa_ids where k='milestone'), false));
select pg_temp.as_user('c3333333-3333-3333-3333-3333333c5a03');
select pg_temp.ok('wieder sichtbar für Cara', jsonb_array_length(public.community_share_list('feed')->'items') = 1);

-- ── Melden und Blockieren ───────────────────────────────────────────────────
select pg_temp.as_user('a1111111-1111-1111-1111-1111111c5a01');
select pg_temp.ok('eigene Karte nicht meldbar', public.community_share_report((select v from qa_ids where k='badge'),'spam') = 'invalid');
select pg_temp.ok('eigene Karte nicht pfotbar', public.community_share_react((select v from qa_ids where k='badge'))->>'error' = 'not_found');
select pg_temp.as_user('c3333333-3333-3333-3333-3333333c5a03');
select pg_temp.ok('Grund illegal (noch) nicht angenommen',
  public.community_share_report((select v from qa_ids where k='milestone'),'illegal') = 'invalid');
select pg_temp.ok('Cara meldet und blockiert',
  public.community_share_report((select v from qa_ids where k='milestone'),'spam','Test',true) = 'ok');
select pg_temp.ok('nach Blockieren sieht Cara die Karte nicht mehr', jsonb_array_length(public.community_share_list('feed')->'items') = 0);
reset role;
select pg_temp.ok('Meldung mit Quelle share, content_id und Kopie der Karte',
  (select r.source = 'share' and r.content_id = (select v from qa_ids where k='milestone')
     and r.group_id = '9c000000-0000-0000-0000-0000000c5a01' and r.also_blocked
     and r.context->0->'payload'->>'key' = 'milestone:trainings:50'
   from public.community_reports r where r.reporter_id = 'c3333333-3333-3333-3333-3333333c5a03'));
select pg_temp.ok('Blockieren eingetragen',
  exists(select 1 from public.contact_blocks where blocker_id='c3333333-3333-3333-3333-3333333c5a03' and blocked_id='a1111111-1111-1111-1111-1111111c5a01'));
set local role authenticated;
select pg_temp.as_user('a1111111-1111-1111-1111-1111111c5a01');
select pg_temp.ok('Anna sieht Caras Pfote nach Blockieren nicht mehr',
  (select (i->>'paws')::int from jsonb_array_elements(public.community_share_list('mine')->'items') i where i->>'kind'='milestone') = 0);

-- ── Notbremse ───────────────────────────────────────────────────────────────
reset role;
update public.community_switches set enabled = false where feature = 'shares';
set local role authenticated;
select pg_temp.as_user('a1111111-1111-1111-1111-1111111c5a01');
select pg_temp.ok('Notbremse: kein neues Teilen',
  public.community_share_create('milestone','{"milestone_id":"tracks","count":10,"date":"2026-12-01"}','contacts')->>'error' = 'disabled');
select pg_temp.as_user('b2222222-2222-2222-2222-2222222c5a02');
select pg_temp.ok('Notbremse: Pfote zurücknehmen geht',
  (public.community_share_react((select v from qa_ids where k='badge'), false)->>'paws')::int = 0);
select pg_temp.ok('Notbremse: keine neue Pfote',
  public.community_share_react((select v from qa_ids where k='badge'))->>'error' = 'disabled');
select pg_temp.ok('Notbremse: Lesen geht weiter', jsonb_array_length(public.community_share_list('feed')->'items') = 2);
reset role;
update public.community_switches set enabled = true where feature = 'shares';
set local role authenticated;

-- ── Ratenbremse ─────────────────────────────────────────────────────────────
select pg_temp.as_user('a1111111-1111-1111-1111-1111111c5a01');
do $$ declare i int; begin
  for i in 1..7 loop
    perform public.community_share_create('milestone', jsonb_build_object('milestone_id','tracks','count',i,'date','2026-12-01'),'contacts');
  end loop;
end $$;
select pg_temp.ok('höchstens 10 pro Tag (auch zurückgezogene zählen)',
  public.community_share_create('milestone','{"milestone_id":"tracks","count":99,"date":"2026-12-01"}','contacts')->>'error' = 'rate_limited');

-- ── Zurückziehen ────────────────────────────────────────────────────────────
select pg_temp.as_user('b2222222-2222-2222-2222-2222222c5a02');
select pg_temp.ok('fremde Karte nicht zurückziehbar', not public.community_share_withdraw((select v from qa_ids where k='badge')));
select pg_temp.as_user('a1111111-1111-1111-1111-1111111c5a01');
select pg_temp.ok('Anna zieht Abzeichen zurück', public.community_share_withdraw((select v from qa_ids where k='badge')));
select pg_temp.ok('zurückgezogen: nicht mehr in «Ich teile»',
  not exists(select 1 from jsonb_array_elements(public.community_share_list('mine')->'items') i where i->>'kind'='badge'));
select pg_temp.as_user('b2222222-2222-2222-2222-2222222c5a02');
select pg_temp.ok('zurückgezogen: Ben sieht es nicht mehr',
  not exists(select 1 from jsonb_array_elements(public.community_share_list('feed')->'items') i where i->>'kind'='badge'));

-- ── Pfoten-Sammelmitteilung (E3) ────────────────────────────────────────────
select pg_temp.as_user('a1111111-1111-1111-1111-1111111c5a01');
select pg_temp.ok('Schalter lesen: aus', public.community_share_paws_setting() = false);
select pg_temp.as_user('b2222222-2222-2222-2222-2222222c5a02');
select pg_temp.ok('Ben gibt Pfote auf Prüfung', (public.community_share_react((select v from qa_ids where k='exam'))->>'paws')::int = 1);
reset role;
select public.community_share_paws_digest();
select pg_temp.ok('ausgeschaltet: keine Mitteilung',
  not exists(select 1 from public.group_notify_outbox where kind='share_paws'));
set local role authenticated;
select pg_temp.as_user('a1111111-1111-1111-1111-1111111c5a01');
select pg_temp.ok('Anna schaltet ein', public.community_share_paws_setting(true) = true);
reset role;
select pg_temp.ok('Sammelmitteilung eingereiht', (public.community_share_paws_digest()->>'queued')::int = 1);
select pg_temp.ok('Text ohne Ort und Inhalt der Karte',
  (select title = 'Pfoten für deine Erfolge' and body = '1 Pfote für deinen geteilten Erfolg.' and data->>'type' = 'community_shares'
   from public.group_notify_outbox where kind='share_paws' and user_id='a1111111-1111-1111-1111-1111111c5a01'));
select pg_temp.ok('höchstens eine pro Tag', (public.community_share_paws_digest()->>'queued')::int = 0
  and (select count(*) from public.group_notify_outbox where kind='share_paws') = 1);

-- ── Aufräumen (Regel 5) ─────────────────────────────────────────────────────
update public.community_shares set withdrawn_at = now() - interval '31 days'
 where id in ((select v from qa_ids where k='badge'));
update public.community_shares set hidden_at = now() - interval '31 days', note = 'gemeldet'
 where id in ((select v from qa_ids where k='milestone'));
select pg_temp.ok('Aufräumen leert genau eine Karte', (public.community_purge()->>'shares_cleared')::int = 1);
select pg_temp.ok('zurückgezogene Karte: Hundename und Text leer, Zeile bleibt',
  (select dog_name is null and note is null and purged_at is not null and payload ? 'key'
   from public.community_shares where id=(select v from qa_ids where k='badge')));
select pg_temp.ok('offene Meldung schützt die Karte',
  (select note = 'gemeldet' and purged_at is null from public.community_shares where id=(select v from qa_ids where k='milestone')));
update public.community_reports set status='resolved' where content_id=(select v from qa_ids where k='milestone');
select pg_temp.ok('nach Abschluss der Meldung wird geleert',
  (public.community_purge()->>'shares_cleared')::int = 1);
select pg_temp.ok('Prüfungsbuch unverändert',
  (select count(*) from public.dog_exam_results where owner_id='a1111111-1111-1111-1111-1111111c5a01' and deleted_at is null) = 2);

-- ── Konto löschen ───────────────────────────────────────────────────────────
-- Wie die Kontolöschung: zuerst die Hunde (im Fall ohne Fremdschlüssel-Kaskade), dann das Konto.
delete from public.dogs where owner_id = 'a1111111-1111-1111-1111-1111111c5a01';
delete from auth.users where id = 'a1111111-1111-1111-1111-1111111c5a01';
select pg_temp.ok('Konto löschen löscht Karten und Pfoten',
  not exists(select 1 from public.community_shares where author_id='a1111111-1111-1111-1111-1111111c5a01')
  and not exists(select 1 from public.community_share_reactions where share_id in (select v from qa_ids)));
select pg_temp.ok('Meldung bleibt (Aufbewahrung #386)',
  exists(select 1 from public.community_reports where content_id=(select v from qa_ids where k='milestone')));

select 'COMMUNITY_SHARES|PASS|assertions='||count(*) from qa_assertions;
rollback;
