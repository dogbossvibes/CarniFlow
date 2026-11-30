-- ANYVO Betreuung (30.11.2026): Betreuungs-Steckbrief pro Hund und eine
-- schmale Leseschnittstelle für aktive, zeitlich begrenzte Freigaben.
--
-- Rein additiv: eine neue Tabelle, eine neue Spalte (default false) und eine
-- neue Funktion. Bestehende Freigaben, Gesundheitsdaten und Funktionen
-- (can_view_dog_health, list_received_health_dogs, Tabellen-RLS) bleiben
-- unverändert. Keine Datenmigration, keine Löschung, kein Überschreiben.

-- 1) Neues Leserecht auf der bestehenden Freigabe. Bestehende Zeilen erhalten
--    false und sehen dadurch nichts Neues.
alter table public.dog_health_access_grants
  add column if not exists can_view_care_profile boolean not null default false;

-- 2) Steckbrief: genau eine Zeile pro Hund, nur der Besitzer schreibt.
create table if not exists public.dog_care_profiles (
  dog_id            uuid primary key references public.dogs(id) on delete cascade,
  owner_id          uuid not null references auth.users(id) on delete cascade,
  feeding           text,
  daily_routine     text,
  good_to_know      text,
  emergency_contact text,
  emergency_vet     text,
  -- Kopie der Kommandos (Name, Hörzeichen, Sichtzeichen) für die Betreuung.
  -- Die Kommandoliste selbst bleibt auf dem Gerät des Besitzers (AsyncStorage);
  -- die App schreibt hier nur eine Lesekopie, höchstens 30 Einträge.
  care_commands     jsonb not null default '[]'::jsonb,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint dog_care_profiles_length_check check (
    char_length(coalesce(feeding, '')) <= 2000
    and char_length(coalesce(daily_routine, '')) <= 2000
    and char_length(coalesce(good_to_know, '')) <= 2000
    and char_length(coalesce(emergency_contact, '')) <= 500
    and char_length(coalesce(emergency_vet, '')) <= 500
  ),
  constraint dog_care_profiles_commands_check check (
    jsonb_typeof(care_commands) = 'array'
    and jsonb_array_length(care_commands) <= 30
    and pg_column_size(care_commands) <= 32768
  )
);

alter table public.dog_care_profiles enable row level security;

drop policy if exists dog_care_profiles_owner_select on public.dog_care_profiles;
create policy dog_care_profiles_owner_select on public.dog_care_profiles
  for select to authenticated
  using (owner_id = auth.uid() and public.health_dog_owner_matches(dog_id, auth.uid()));

drop policy if exists dog_care_profiles_owner_insert on public.dog_care_profiles;
create policy dog_care_profiles_owner_insert on public.dog_care_profiles
  for insert to authenticated
  with check (owner_id = auth.uid() and public.health_dog_owner_matches(dog_id, auth.uid()));

drop policy if exists dog_care_profiles_owner_update on public.dog_care_profiles;
create policy dog_care_profiles_owner_update on public.dog_care_profiles
  for update to authenticated
  using (owner_id = auth.uid() and public.health_dog_owner_matches(dog_id, auth.uid()))
  with check (owner_id = auth.uid() and public.health_dog_owner_matches(dog_id, auth.uid()));

-- Bewusst keine Delete-Policy: der Steckbrief wird geleert, nicht gelöscht.
-- Mit dem Hund verschwindet er über on delete cascade wie alle Hundedaten.

revoke all on public.dog_care_profiles from anon;
grant select, insert, update on public.dog_care_profiles to authenticated;

-- 3) Leseschnittstelle für die Betreuungsperson. Gibt nur Felder zurück, die
--    eine aktive Freigabe ausdrücklich erlaubt; sonst null. Empfänger haben
--    keinen direkten Tabellenzugriff auf dog_care_profiles.
create or replace function public.get_shared_dog_care(p_dog_id uuid)
returns jsonb
language plpgsql
security definer
stable
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
  v_care boolean := false;
  v_emergency boolean := false;
  v_allergies boolean := false;
  v_medications boolean := false;
  v_expires timestamptz;
  v_unlimited boolean := false;
  v_profile public.dog_care_profiles%rowtype;
  v_result jsonb;
begin
  if v_uid is null or p_dog_id is null then
    return null;
  end if;

  select d.owner_id into v_owner from public.dogs d where d.id = p_dog_id;
  if v_owner is null or v_owner = v_uid then
    return null;
  end if;

  select
    coalesce(bool_or(g.can_view_care_profile), false),
    coalesce(bool_or(g.can_view_emergency_info), false),
    coalesce(bool_or(g.can_view_allergies), false),
    coalesce(bool_or(g.can_view_medications), false),
    max(g.expires_at),
    coalesce(bool_or(g.expires_at is null), false)
  into v_care, v_emergency, v_allergies, v_medications, v_expires, v_unlimited
  from public.dog_health_access_grants g
  where g.dog_id = p_dog_id
    and g.owner_id = v_owner
    and g.grantee_user_id = v_uid
    and g.revoked_at is null
    and g.starts_at <= now()
    and (g.expires_at is null or g.expires_at > now())
    and public.health_grant_connection_valid(g.connection_id, g.owner_id, g.grantee_user_id);

  if not (v_care or v_emergency) then
    return null;
  end if;

  select * into v_profile from public.dog_care_profiles p
  where p.dog_id = p_dog_id and p.owner_id = v_owner;

  v_result := jsonb_build_object(
    'dog_id', p_dog_id,
    'access_until', case when v_unlimited then null else v_expires end
  );

  if v_care then
    v_result := v_result || jsonb_build_object(
      'care', jsonb_build_object(
        'feeding', v_profile.feeding,
        'daily_routine', v_profile.daily_routine,
        'good_to_know', v_profile.good_to_know
      ),
      -- Lesekopie aus dem Steckbrief (Reihenfolge wie gespeichert); ohne Steckbrief leer.
      'commands', coalesce((
        select jsonb_agg(jsonb_build_object('name', c.value->>'name', 'verbal_cue', c.value->>'verbal_cue', 'hand_signal', c.value->>'hand_signal') order by c.ordinality)
        from jsonb_array_elements(coalesce(v_profile.care_commands, '[]'::jsonb)) with ordinality c
        where jsonb_typeof(c.value) = 'object' and coalesce(c.value->>'name', '') <> ''
      ), '[]'::jsonb)
    );
  end if;

  if v_emergency then
    v_result := v_result || jsonb_build_object(
      'emergency', jsonb_build_object(
        'contact', v_profile.emergency_contact,
        'vet', coalesce(nullif(v_profile.emergency_vet, ''), (select d.vet from public.dogs d where d.id = p_dog_id)),
        'microchip', (select d.microchip_number from public.dogs d where d.id = p_dog_id)
      )
    );
  end if;

  if v_allergies then
    v_result := v_result || jsonb_build_object(
      'allergies', coalesce((
        select jsonb_agg(jsonb_build_object('name', a.name, 'kind', a.kind, 'note', a.note) order by a.name)
        from (
          select name, kind, note from public.dog_health_conditions
          where dog_id = p_dog_id and owner_id = v_owner
            and kind in ('allergy', 'intolerance')
            and status not in ('resolved', 'historical', 'inactive')
          order by name
          limit 30
        ) a
      ), '[]'::jsonb)
    );
  end if;

  if v_medications then
    v_result := v_result || jsonb_build_object(
      'medications', coalesce((
        select jsonb_agg(jsonb_build_object('name', m.name, 'dosage', m.dosage, 'dose_amount', m.dose_amount, 'dose_unit', m.dose_unit, 'frequency', m.frequency, 'note', m.note) order by m.name)
        from (
          select name, dosage, dose_amount, dose_unit, frequency, note from public.dog_health_medications
          where dog_id = p_dog_id and owner_id = v_owner and is_active
          order by name
          limit 30
        ) m
      ), '[]'::jsonb)
    );
  end if;

  return v_result;
end;
$$;

revoke all on function public.get_shared_dog_care(uuid) from public, anon;
grant execute on function public.get_shared_dog_care(uuid) to authenticated;
