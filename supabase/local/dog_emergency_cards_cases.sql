-- Lokale Fälle für 20261209120000_dog_emergency_cards (Notfallkarte).
-- Nur gegen eine lokale Wegwerf-Datenbank ausführen, nie gegen Staging/Production.
-- Erwartet: Migration 20261130120000, 20261209120000, 20261214120000 (Gewicht) und 20261230120000 (Vermisst) angewendet.
\set ON_ERROR_STOP 1
begin;
create or replace function pg_temp.assert(label text, ok boolean) returns void language plpgsql as $$
begin if not coalesce(ok, false) then raise exception 'FAIL: %', label; end if; raise notice 'ok: %', label; end $$;

insert into auth.users values ('a0000000-0000-0000-0000-000000000001'), ('a0000000-0000-0000-0000-000000000002');
insert into public.dogs (id, owner_id, name, breed, gender, vet, microchip_number)
  values ('d0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Malu', 'Malinois', 'female', 'Praxis Hund', '756000');
insert into public.dog_care_profiles (dog_id, owner_id, emergency_contact, emergency_vet)
  values ('d0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Anna 079', 'Tierspital 24h');
insert into public.dog_health_conditions (owner_id, dog_id, kind, name, status) values
  ('a0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'allergy', 'Huhn', 'active'),
  ('a0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'diagnosis', 'Geheim', 'active'),
  ('a0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'allergy', 'Alt', 'resolved');
insert into public.dog_health_medications (owner_id, dog_id, name, dose_amount, dose_unit, is_active) values
  ('a0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'Apoquel', 16, 'mg', true),
  ('a0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'Abgesetzt', null, null, false);

-- Besitzer legt Karte an (Token 'tok-...-1', nur Prüfsumme)
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', true);
insert into public.dog_emergency_cards (id, dog_id, owner_id, token_hash, expires_at)
  values ('c0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001',
          encode(sha256(convert_to('tok-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-1', 'UTF8')), 'hex'), now() + interval '7 days');
select pg_temp.assert('owner sees own card', (select count(*) = 1 from public.dog_emergency_cards));

-- Fremde Person: sieht nichts, kann nicht für fremden Hund anlegen
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', true);
select pg_temp.assert('stranger sees no card rows', (select count(*) = 0 from public.dog_emergency_cards));
do $$ begin
  insert into public.dog_emergency_cards (dog_id, owner_id, token_hash) values ('d0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000002', repeat('b', 64));
  raise exception 'FAIL: stranger insert allowed';
exception when insufficient_privilege then raise notice 'ok: stranger insert denied'; end $$;
update public.dog_emergency_cards set revoked_at = null, show_microchip = true;
reset role;
select pg_temp.assert('stranger update had no effect', (select not show_microchip from public.dog_emergency_cards));

-- Anonym: direkte Tabelle verboten, RPC mit Schlüssel erlaubt
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
do $$ begin perform 1 from public.dog_emergency_cards; raise exception 'FAIL: anon table read'; exception when insufficient_privilege then raise notice 'ok: anon table denied'; end $$;
select pg_temp.assert('anon valid token returns card', (select public.get_emergency_card('tok-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-1') ->> 'name' = 'Malu'));
select pg_temp.assert('only active allergies, no diagnoses', (select public.get_emergency_card('tok-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-1') -> 'allergies' = '[{"name":"Huhn","kind":"allergy"}]'::jsonb));
select pg_temp.assert('only active medications', (select jsonb_array_length(public.get_emergency_card('tok-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-1') -> 'medications') = 1));
select pg_temp.assert('vet from care profile, contact shown', (select public.get_emergency_card('tok-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-1') @> '{"vet":"Tierspital 24h","contact":"Anna 079"}'::jsonb));
select pg_temp.assert('microchip hidden by default', (select not (public.get_emergency_card('tok-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-1') ? 'microchip')));
select pg_temp.assert('wrong token returns null', (select public.get_emergency_card('tok-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-2') is null));
select pg_temp.assert('short token returns null', (select public.get_emergency_card('x') is null));
select pg_temp.assert('null token returns null', (select public.get_emergency_card(null) is null));
reset role;
select pg_temp.assert('opening records last_opened_at', (select last_opened_at is not null from public.dog_emergency_cards));

-- Besitzer schaltet Felder ab, sperrt; Sperre ist endgültig
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', true);
update public.dog_emergency_cards set show_contact = false, show_medications = false;
reset role; set local role anon;
select pg_temp.assert('unticked fields disappear', (select not (public.get_emergency_card('tok-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-1') ?| array['contact','medications'])));
reset role; set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', true);
do $$ begin update public.dog_emergency_cards set token_hash = repeat('c', 64); raise exception 'FAIL: token change allowed'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: token immutable'; end $$;
update public.dog_emergency_cards set revoked_at = now();
do $$ begin update public.dog_emergency_cards set revoked_at = null; raise exception 'FAIL: reactivation allowed'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: no reactivation'; end $$;
reset role; set local role anon;
select pg_temp.assert('revoked card returns null', (select public.get_emergency_card('tok-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-1') is null));
reset role;

-- Abgelaufene Karte
insert into public.dog_emergency_cards (dog_id, owner_id, token_hash, created_at, expires_at)
  values ('d0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001',
          encode(sha256(convert_to('tok-eeeeeeeeeeeeeeeeeeeeeeeeeeeeee-3', 'UTF8')), 'hex'), now() - interval '2 days', now() - interval '1 day');
set local role anon;
select pg_temp.assert('expired card returns null', (select public.get_emergency_card('tok-eeeeeeeeeeeeeeeeeeeeeeeeeeeeee-3') is null));
reset role;
select pg_temp.assert('no row deleted', (select count(*) = 2 from public.dog_emergency_cards));

-- Gewicht (20261214120000): bestehende/Standard-Karten ohne Gewicht; eingeschaltet
-- neuester Messwert (Datum, dann Erfassungszeit), sonst dogs.weight_kg, sonst nichts.
insert into public.dogs (id, owner_id, name, weight_kg) values
  ('d0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000001', 'Bo', 31.5),
  ('d0000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000001', 'Kim', null);
update public.dogs set weight_kg = 40 where id = 'd0000000-0000-0000-0000-000000000001';
insert into public.dog_health_entries (owner_id, dog_id, entry_date, weight_kg, created_at) values
  ('a0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', '2026-11-01', 27.0, now() - interval '3 days'),
  ('a0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', '2026-12-01', 28.1, now() - interval '2 days'),
  ('a0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', '2026-12-01', 28.4, now() - interval '1 day'),
  ('a0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', '2026-12-03', null, now());
insert into public.dog_emergency_cards (dog_id, owner_id, token_hash) values
  ('d0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', encode(sha256(convert_to('tok-wwwwwwwwwwwwwwwwwwwwwwwwwwwwww-4', 'UTF8')), 'hex'));
insert into public.dog_emergency_cards (dog_id, owner_id, token_hash, show_weight) values
  ('d0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', encode(sha256(convert_to('tok-wwwwwwwwwwwwwwwwwwwwwwwwwwwwww-5', 'UTF8')), 'hex'), true),
  ('d0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000001', encode(sha256(convert_to('tok-wwwwwwwwwwwwwwwwwwwwwwwwwwwwww-6', 'UTF8')), 'hex'), true),
  ('d0000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000001', encode(sha256(convert_to('tok-wwwwwwwwwwwwwwwwwwwwwwwwwwwwww-7', 'UTF8')), 'hex'), true);
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select pg_temp.assert('weight off by default', (select not (public.get_emergency_card('tok-wwwwwwwwwwwwwwwwwwwwwwwwwwwwww-4') ? 'weight')));
select pg_temp.assert('weight is newest measurement, only value and unit', (select public.get_emergency_card('tok-wwwwwwwwwwwwwwwwwwwwwwwwwwwwww-5') -> 'weight' = '{"value":28.4,"unit":"kg"}'::jsonb));
select pg_temp.assert('weight falls back to dog profile', (select public.get_emergency_card('tok-wwwwwwwwwwwwwwwwwwwwwwwwwwwwww-6') -> 'weight' = '{"value":31.5,"unit":"kg"}'::jsonb));
select pg_temp.assert('no weight recorded, no weight key', (select not (public.get_emergency_card('tok-wwwwwwwwwwwwwwwwwwwwwwwwwwwwww-7') ? 'weight')));
reset role;

-- Vermisst-Modus (20261230120000): Standard aus; nur aktiv zwischen Beginn und Ende;
-- nur Besitzer:in kann ihn setzen; Grenzen für Dauer und Textlänge.
set local role anon;
select pg_temp.assert('existing card has no lost block', (select not (public.get_emergency_card('tok-wwwwwwwwwwwwwwwwwwwwwwwwwwwwww-5') ? 'lost')));
reset role; set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', true);
update public.dog_emergency_cards set lost_since = now(), lost_until = now() + interval '14 days', lost_phone = '000';
reset role;
select pg_temp.assert('stranger cannot switch on missing mode', (select count(*) = 0 from public.dog_emergency_cards where lost_since is not null));
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', true);
update public.dog_emergency_cards set lost_since = now() - interval '1 hour', lost_until = now() + interval '14 days',
  lost_phone = ' 079 123 45 67 ', lost_area = 'Werdhölzli', lost_note = ''
  where token_hash = encode(sha256(convert_to('tok-wwwwwwwwwwwwwwwwwwwwwwwwwwwwww-5', 'UTF8')), 'hex');
reset role; set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select pg_temp.assert('active missing mode shows phone, area, no empty note', (select
  (public.get_emergency_card('tok-wwwwwwwwwwwwwwwwwwwwwwwwwwwwww-5') -> 'lost') - 'since' = '{"phone":"079 123 45 67","area":"Werdhölzli","note":null}'::jsonb));
select pg_temp.assert('missing mode keeps the normal card fields', (select public.get_emergency_card('tok-wwwwwwwwwwwwwwwwwwwwwwwwwwwwww-5') ?& array['name','weight','allergies','lost']));
select pg_temp.assert('other cards stay unaffected', (select not (public.get_emergency_card('tok-wwwwwwwwwwwwwwwwwwwwwwwwwwwwww-6') ? 'lost')));
reset role; set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000001', true);
update public.dog_emergency_cards set lost_until = now()
  where token_hash = encode(sha256(convert_to('tok-wwwwwwwwwwwwwwwwwwwwwwwwwwwwww-5', 'UTF8')), 'hex');
reset role; set local role anon;
select pg_temp.assert('ended missing mode disappears', (select not (public.get_emergency_card('tok-wwwwwwwwwwwwwwwwwwwwwwwwwwwwww-5') ? 'lost')));
reset role;
select pg_temp.assert('ended missing mode keeps the typed details', (select lost_phone = ' 079 123 45 67 ' from public.dog_emergency_cards
  where token_hash = encode(sha256(convert_to('tok-wwwwwwwwwwwwwwwwwwwwwwwwwwwwww-5', 'UTF8')), 'hex')));
do $$ begin
  update public.dog_emergency_cards set lost_since = now(), lost_until = now() + interval '60 days';
  raise exception 'FAIL: missing mode longer than 31 days';
exception when check_violation then raise notice 'ok: missing mode max 31 days'; end $$;
do $$ begin
  update public.dog_emergency_cards set lost_since = now(), lost_until = null;
  raise exception 'FAIL: start without end';
exception when check_violation then raise notice 'ok: start needs end'; end $$;
do $$ begin
  update public.dog_emergency_cards set lost_note = repeat('x', 201);
  raise exception 'FAIL: note too long';
exception when check_violation then raise notice 'ok: note limited'; end $$;
rollback;
