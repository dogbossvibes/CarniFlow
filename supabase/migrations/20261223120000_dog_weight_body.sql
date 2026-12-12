-- ANYVO Gewichtsverlauf Teil 2 (12.12.2026): Wohlfühlbereich, erwartete Endgrösse und
-- Körperzustand (Body Condition Score, 9 Stufen nach WSAVA) je Hund.
--
-- Rein additiv: zwei neue Tabellen, keine Änderung an bestehenden Tabellen oder Daten,
-- keine Datenmigration, kein Löschen. Lesen wie Gewichtsmessungen (Besitzer:in oder
-- Gesundheitsfreigabe mit can_view_weight), Schreiben nur Besitzer:in des Hundes.
-- Werte stammen immer von der Besitzerin / dem Besitzer, ANYVO setzt keine Vorgaben.

create table if not exists public.dog_weight_settings (
  dog_id            uuid primary key references public.dogs(id) on delete cascade,
  owner_id          uuid not null references auth.users(id) on delete cascade,
  comfort_min_kg    numeric(6,2),
  comfort_max_kg    numeric(6,2),
  -- Erwartete Grösse ausgewachsen (Wachstumskurve Junghund): xs < 6.5 kg, s 6.5–9,
  -- m 9–15, l 15–30, xl 30–40, xxl ab 40 kg (ohne Kurve).
  adult_size_class  text,
  updated_at        timestamptz not null default now(),
  constraint dog_weight_settings_min_positive_chk check (comfort_min_kg is null or comfort_min_kg > 0),
  constraint dog_weight_settings_max_positive_chk check (comfort_max_kg is null or comfort_max_kg > 0),
  constraint dog_weight_settings_range_chk check (comfort_min_kg is null or comfort_max_kg is null or comfort_min_kg < comfort_max_kg),
  constraint dog_weight_settings_size_class_chk check (adult_size_class is null or adult_size_class in ('xs', 's', 'm', 'l', 'xl', 'xxl'))
);

create table if not exists public.dog_body_condition_scores (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references auth.users(id) on delete cascade,
  dog_id      uuid not null references public.dogs(id) on delete cascade,
  scored_on   date not null default current_date,
  score       smallint not null,
  note        text,
  created_at  timestamptz not null default now(),
  constraint dog_body_condition_scores_score_chk check (score between 1 and 9)
);

create index if not exists dog_body_condition_scores_dog_date_idx
  on public.dog_body_condition_scores (dog_id, scored_on desc, created_at desc);

alter table public.dog_weight_settings enable row level security;
alter table public.dog_body_condition_scores enable row level security;

drop policy if exists dog_weight_settings_select on public.dog_weight_settings;
create policy dog_weight_settings_select on public.dog_weight_settings
  for select using (public.can_view_dog_health(dog_id, 'can_view_weight'));
drop policy if exists dog_weight_settings_insert on public.dog_weight_settings;
create policy dog_weight_settings_insert on public.dog_weight_settings
  for insert with check (owner_id = auth.uid() and public.health_dog_owner_matches(dog_id, owner_id));
drop policy if exists dog_weight_settings_update on public.dog_weight_settings;
create policy dog_weight_settings_update on public.dog_weight_settings
  for update using (owner_id = auth.uid() and public.health_dog_owner_matches(dog_id, owner_id))
  with check (owner_id = auth.uid() and public.health_dog_owner_matches(dog_id, owner_id));
drop policy if exists dog_weight_settings_delete on public.dog_weight_settings;
create policy dog_weight_settings_delete on public.dog_weight_settings
  for delete using (owner_id = auth.uid() and public.health_dog_owner_matches(dog_id, owner_id));

drop policy if exists dog_body_condition_scores_select on public.dog_body_condition_scores;
create policy dog_body_condition_scores_select on public.dog_body_condition_scores
  for select using (public.can_view_dog_health(dog_id, 'can_view_weight'));
drop policy if exists dog_body_condition_scores_insert on public.dog_body_condition_scores;
create policy dog_body_condition_scores_insert on public.dog_body_condition_scores
  for insert with check (owner_id = auth.uid() and public.health_dog_owner_matches(dog_id, owner_id));
drop policy if exists dog_body_condition_scores_update on public.dog_body_condition_scores;
create policy dog_body_condition_scores_update on public.dog_body_condition_scores
  for update using (owner_id = auth.uid() and public.health_dog_owner_matches(dog_id, owner_id))
  with check (owner_id = auth.uid() and public.health_dog_owner_matches(dog_id, owner_id));
drop policy if exists dog_body_condition_scores_delete on public.dog_body_condition_scores;
create policy dog_body_condition_scores_delete on public.dog_body_condition_scores
  for delete using (owner_id = auth.uid() and public.health_dog_owner_matches(dog_id, owner_id));

grant select, insert, update, delete on public.dog_weight_settings to authenticated;
grant select, insert, update, delete on public.dog_body_condition_scores to authenticated;
revoke all on public.dog_weight_settings from anon;
revoke all on public.dog_body_condition_scores from anon;
