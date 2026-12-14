-- ANYVO Notfallkarte: Vermisst-Modus (14.12.2026).
--
-- Rein additiv: fünf neue, leere Spalten an dog_emergency_cards und
-- get_emergency_card mit gleicher Signatur und gleichen Rechten neu, ergänzt um
-- den Block «lost». Bestehende Karten bleiben unverändert (Vermisst-Modus aus).
-- Keine Datenmigration, keine Löschung, kein Überschreiben.
--
-- Vermisst-Modus ist an, wenn lost_since gesetzt ist und lost_until in der
-- Zukunft liegt. Die App setzt lost_until beim Einschalten auf +14 Tage und beim
-- Ausschalten auf jetzt. Telefon, Gegend und Hinweis tippt die Halterin selbst
-- ein (freiwillig); die Gegend ist nur Text, kein GPS-Punkt.

alter table public.dog_emergency_cards
  add column if not exists lost_since timestamptz,
  add column if not exists lost_until timestamptz,
  add column if not exists lost_phone text,
  add column if not exists lost_area  text,
  add column if not exists lost_note  text;

alter table public.dog_emergency_cards
  drop constraint if exists dog_emergency_cards_lost_check;
alter table public.dog_emergency_cards
  add constraint dog_emergency_cards_lost_check check (
    (lost_since is null and lost_until is null)
    or (lost_since is not null and lost_until is not null and lost_until >= lost_since
        and lost_until <= lost_since + interval '31 days')
  );

alter table public.dog_emergency_cards
  drop constraint if exists dog_emergency_cards_lost_text_check;
alter table public.dog_emergency_cards
  add constraint dog_emergency_cards_lost_text_check check (
    (lost_phone is null or char_length(lost_phone) <= 40)
    and (lost_area is null or char_length(lost_area) <= 80)
    and (lost_note is null or char_length(lost_note) <= 200)
  );

create or replace function public.get_emergency_card(p_token text)
returns jsonb
language plpgsql
security definer
volatile
set search_path = pg_catalog, public
as $$
declare
  v_card public.dog_emergency_cards%rowtype;
  v_dog public.dogs%rowtype;
  v_profile public.dog_care_profiles%rowtype;
  v_weight numeric;
  v_result jsonb;
begin
  if p_token is null or length(p_token) < 24 or length(p_token) > 128 then
    return null;
  end if;

  select * into v_card from public.dog_emergency_cards c
  where c.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
    and c.revoked_at is null
    and (c.expires_at is null or c.expires_at > now());
  if not found then
    return null;
  end if;

  select * into v_dog from public.dogs d where d.id = v_card.dog_id and d.owner_id = v_card.owner_id;
  if not found then
    return null;
  end if;

  select * into v_profile from public.dog_care_profiles p
  where p.dog_id = v_card.dog_id and p.owner_id = v_card.owner_id;

  update public.dog_emergency_cards set last_opened_at = now() where id = v_card.id;

  v_result := jsonb_build_object(
    'name', v_dog.name,
    'expires_at', v_card.expires_at
  );

  -- Vermisst-Modus: nur solange aktiv; nur was die Halterin dafür eingetippt hat.
  if v_card.lost_since is not null and v_card.lost_until > now() then
    v_result := v_result || jsonb_build_object('lost', jsonb_build_object(
      'since', v_card.lost_since,
      'phone', nullif(btrim(v_card.lost_phone), ''),
      'area',  nullif(btrim(v_card.lost_area), ''),
      'note',  nullif(btrim(v_card.lost_note), '')
    ));
  end if;

  if v_card.show_breed then
    v_result := v_result || jsonb_build_object('breed', v_dog.breed, 'gender', v_dog.gender);
  end if;

  if v_card.show_weight then
    select e.weight_kg into v_weight from public.dog_health_entries e
    where e.dog_id = v_card.dog_id and e.owner_id = v_card.owner_id and e.weight_kg is not null
    order by e.entry_date desc, e.created_at desc nulls last
    limit 1;
    v_weight := coalesce(v_weight, v_dog.weight_kg);
    if v_weight is not null then
      v_result := v_result || jsonb_build_object('weight', jsonb_build_object('value', v_weight, 'unit', 'kg'));
    end if;
  end if;

  if v_card.show_allergies then
    v_result := v_result || jsonb_build_object('allergies', coalesce((
      select jsonb_agg(jsonb_build_object('name', a.name, 'kind', a.kind) order by a.name)
      from (
        select name, kind from public.dog_health_conditions
        where dog_id = v_card.dog_id and owner_id = v_card.owner_id
          and kind in ('allergy', 'intolerance')
          and status not in ('resolved', 'historical', 'inactive')
        order by name limit 20
      ) a), '[]'::jsonb));
  end if;

  if v_card.show_medications then
    v_result := v_result || jsonb_build_object('medications', coalesce((
      select jsonb_agg(jsonb_build_object('name', m.name, 'dosage', m.dosage, 'dose_amount', m.dose_amount, 'dose_unit', m.dose_unit, 'frequency', m.frequency) order by m.name)
      from (
        select name, dosage, dose_amount, dose_unit, frequency from public.dog_health_medications
        where dog_id = v_card.dog_id and owner_id = v_card.owner_id and is_active
        order by name limit 20
      ) m), '[]'::jsonb));
  end if;

  if v_card.show_vet then
    v_result := v_result || jsonb_build_object('vet', coalesce(nullif(v_profile.emergency_vet, ''), v_dog.vet));
  end if;

  if v_card.show_contact then
    v_result := v_result || jsonb_build_object('contact', v_profile.emergency_contact);
  end if;

  if v_card.show_microchip then
    v_result := v_result || jsonb_build_object('microchip', v_dog.microchip_number);
  end if;

  return v_result;
end;
$$;

revoke all on function public.get_emergency_card(text) from public;
grant execute on function public.get_emergency_card(text) to anon, authenticated;
