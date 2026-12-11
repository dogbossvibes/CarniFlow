-- ============================================================================
-- 20261220130000_trainer_search_opt_in.sql
-- Trainersuche nur mit Zustimmung (Mockup betreuung-trainer-ablauf/ordnung.png D,
-- Freigabe der Nutzerin 2026-12-11; Datenschutz durch Voreinstellung,
-- DSGVO Art. 25 / revDSG Art. 7).
--
-- Rein additiv: neue Spalte trainer_profiles.listed_in_search, Standard false.
-- Die App (ab diesem PR) zeigt in der Suche nur noch Profile mit true; die
-- Trainer:in schaltet das im Trainer-Profil selbst ein. Verbinden per Code
-- bleibt für alle Profile unverändert möglich.
--
-- Wirkung auf Bestand: bestehende Profile erscheinen nach dem Update der App
-- nicht mehr in der Suche, bis die Trainer:in den Schalter einschaltet. Keine
-- Zeile wird gelöscht; Code, Verbindungen und Kund:innen bleiben unverändert.
-- Grenze: die Leserechte der Tabelle bleiben wie bisher (ältere App-Stände und
-- die Code-Einlösung lesen weiter direkt). Das Schliessen der Tabelle selbst ist
-- ein eigener Schritt, wenn keine alten App-Stände mehr laufen.
--
-- Spalte ändert die Trainer:in über die bestehende Update-Policy (nur eigenes Profil).
-- Anwendung: zuerst Staging; Production NUR mit ausdrücklicher Freigabe.
-- ============================================================================

begin;

alter table public.trainer_profiles
  add column if not exists listed_in_search boolean not null default false;

comment on column public.trainer_profiles.listed_in_search is
  'Trainer:in erscheint in der App-Trainersuche (Zustimmung, Standard aus). 2026-12-11.';

commit;
