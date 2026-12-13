-- ANYVO Aktivitätsringe (13.12.2026): Wochenziele für Training und Zughundesport sowie
-- der Bewegungstyp für den Spazier-Richtwert, im selben Datensatz wie das Gassi-Ziel.
--
-- Rein additiv: drei neue, leere Spalten (null erlaubt) an dog_walk_goals. Bestehende
-- Zeilen und Werte bleiben unverändert, nichts wird gelöscht oder umgerechnet. Die
-- Rechte (RLS nur Besitzer:in) gelten unverändert auch für die neuen Spalten.
--
-- training_target: Einheiten pro Woche; null = automatisch (Ring mit Startwert, wenn der
--                  Hund in den letzten 8 Wochen trainiert hat), 0 = aus.
-- pull_km_target:  km Zughundesport pro Woche; null = automatisch, 0 = aus.
-- energy:          'calm' | 'medium' | 'active' oder null (nur für den Richtwert).
-- Die App kommt auch ohne diese Spalten zurecht (dann bleiben die Angaben auf dem Gerät).

alter table public.dog_walk_goals add column if not exists energy text;
alter table public.dog_walk_goals add column if not exists training_target smallint;
alter table public.dog_walk_goals add column if not exists pull_km_target numeric(6,1);

alter table public.dog_walk_goals drop constraint if exists dog_walk_goals_energy_chk;
alter table public.dog_walk_goals add constraint dog_walk_goals_energy_chk
  check (energy is null or energy in ('calm', 'medium', 'active'));
alter table public.dog_walk_goals drop constraint if exists dog_walk_goals_training_chk;
alter table public.dog_walk_goals add constraint dog_walk_goals_training_chk
  check (training_target is null or training_target between 0 and 14);
alter table public.dog_walk_goals drop constraint if exists dog_walk_goals_pull_km_chk;
alter table public.dog_walk_goals add constraint dog_walk_goals_pull_km_chk
  check (pull_km_target is null or pull_km_target between 0 and 300);
