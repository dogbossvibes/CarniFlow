-- ANYVO Notfallkarte (Teil 4 Betreuung, 03.12.2026).
-- Link/QR für Personen ohne Konto. Der Link enthält einen zufälligen Schlüssel
-- (192 Bit); gespeichert wird nur dessen SHA-256-Prüfsumme.
--
-- Rein additiv: eine neue Tabelle und eine neue Funktion. Bestehende Freigaben,
-- Gesundheitsdaten, Steckbriefe und Funktionen bleiben unverändert. Keine
-- Datenmigration, keine Löschung, kein Überschreiben.

create table if not exists public.dog_emergency_cards (
  id                uuid primary key default gen_random_uuid(),
  dog_id            uuid not null references public.dogs(id) on delete cascade,
  owner_id          uuid not null references auth.users(id) on delete cascade,
  token_hash        text not null,
  show_breed        boolean not null default true,
  show_allergies    boolean not null default true,
  show_medications  boolean not null default true,
  show_vet          boolean not null default true,
  show_contact      boolean not null default true,
  show_microchip    boolean not null default false,
  expires_at        timestamptz,
  revoked_at        timestamptz,
  last_opened_at    timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint dog_emergency_cards_token_hash_check check (token_hash ~ '^[0-9a-f]{64}$'),
  constraint dog_emergency_cards_token_hash_key unique (token_hash),
  constraint dog_emergency_cards_dates_check check (expires_at is null or expires_at > created_at)
);

create index if not exists dog_emergency_cards_dog_idx
  on public.dog_emergency_cards (dog_id, revoked_at, expires_at);

alter table public.dog_emergency_cards enable row level security;

drop policy if exists dog_emergency_cards_owner_select on public.dog_emergency_cards;
create policy dog_emergency_cards_owner_select on public.dog_emergency_cards
  for select to authenticated
  using (owner_id = auth.uid() and public.health_dog_owner_matches(dog_id, auth.uid()));

drop policy if exists dog_emergency_cards_owner_insert on public.dog_emergency_cards;
create policy dog_emergency_cards_owner_insert on public.dog_emergency_cards
  for insert to authenticated
  with check (owner_id = auth.uid() and public.health_dog_owner_matches(dog_id, auth.uid()) and revoked_at is null);

drop policy if exists dog_emergency_cards_owner_update on public.dog_emergency_cards;
create policy dog_emergency_cards_owner_update on public.dog_emergency_cards
  for update to authenticated
  using (owner_id = auth.uid() and public.health_dog_owner_matches(dog_id, auth.uid()))
  with check (owner_id = auth.uid() and public.health_dog_owner_matches(dog_id, auth.uid()));

-- Bewusst keine Delete-Policy: gesperrte Karten bleiben als Verlauf erhalten.

revoke all on public.dog_emergency_cards from anon;
grant select, insert, update on public.dog_emergency_cards to authenticated;

-- Schlüssel und Prüfsumme nach dem Anlegen unveränderlich; eine gesperrte Karte
-- kann nicht wieder aktiviert werden (neue Karte = neuer Link).
create or replace function public.dog_emergency_cards_guard()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.token_hash is distinct from old.token_hash
     or new.dog_id is distinct from old.dog_id
     or new.owner_id is distinct from old.owner_id
     or new.created_at is distinct from old.created_at then
    raise exception 'dog_emergency_cards: immutable column';
  end if;
  if old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at then
    raise exception 'dog_emergency_cards: revoked card cannot be reactivated';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists dog_emergency_cards_guard on public.dog_emergency_cards;
create trigger dog_emergency_cards_guard
  before update on public.dog_emergency_cards
  for each row execute function public.dog_emergency_cards_guard();

-- Öffentliche Abfrage über den Schlüssel. Gibt nur angehakte Felder zurück,
-- sonst null. Nie: Adresse, Nachname, E-Mail, Telefon aus dem Profil, Training.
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

  if v_card.show_breed then
    v_result := v_result || jsonb_build_object('breed', v_dog.breed, 'gender', v_dog.gender);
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
