-- ANYVO Gassi-Modus (12.12.2026): Wochenziel für Spaziergänge je Hund.
--
-- Rein additiv: eine neue Tabelle, keine Änderung an bestehenden Tabellen oder Daten,
-- keine Datenmigration, kein Löschen. Die Spaziergänge selbst liegen wie Zughund-Läufe
-- in training_sessions (type = 'gassi', Angaben in track_data.gassi) und brauchen
-- keine Schemaänderung.
--
-- Lesen und Schreiben nur durch die Besitzerin / den Besitzer des Hundes (keine
-- Freigabe an Kontakte, Trainer:innen oder Betreuung). Einheit 'min' (Minuten pro
-- Woche), 'km' (Kilometer pro Woche) oder 'none' (kein Ziel). Beim Löschen des Hundes
-- oder des Kontos verschwindet das Ziel mit (on delete cascade).

create table if not exists public.dog_walk_goals (
  dog_id      uuid primary key references public.dogs(id) on delete cascade,
  owner_id    uuid not null references auth.users(id) on delete cascade,
  unit        text not null,
  target      numeric(7,1) not null default 0,
  updated_at  timestamptz not null default now(),
  constraint dog_walk_goals_unit_chk check (unit in ('min', 'km', 'none')),
  constraint dog_walk_goals_target_chk check (
    (unit = 'none' and target >= 0)
    or (unit = 'min' and target between 30 and 2100)
    or (unit = 'km' and target between 1 and 200)
  )
);

create index if not exists dog_walk_goals_owner_idx on public.dog_walk_goals (owner_id);

alter table public.dog_walk_goals enable row level security;

drop policy if exists dog_walk_goals_select on public.dog_walk_goals;
create policy dog_walk_goals_select on public.dog_walk_goals
  for select using (owner_id = auth.uid() and public.health_dog_owner_matches(dog_id, owner_id));
drop policy if exists dog_walk_goals_insert on public.dog_walk_goals;
create policy dog_walk_goals_insert on public.dog_walk_goals
  for insert with check (owner_id = auth.uid() and public.health_dog_owner_matches(dog_id, owner_id));
drop policy if exists dog_walk_goals_update on public.dog_walk_goals;
create policy dog_walk_goals_update on public.dog_walk_goals
  for update using (owner_id = auth.uid() and public.health_dog_owner_matches(dog_id, owner_id))
  with check (owner_id = auth.uid() and public.health_dog_owner_matches(dog_id, owner_id));
drop policy if exists dog_walk_goals_delete on public.dog_walk_goals;
create policy dog_walk_goals_delete on public.dog_walk_goals
  for delete using (owner_id = auth.uid() and public.health_dog_owner_matches(dog_id, owner_id));

grant select, insert, update, delete on public.dog_walk_goals to authenticated;
revoke all on public.dog_walk_goals from anon;
