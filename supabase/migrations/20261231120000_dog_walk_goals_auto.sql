-- ANYVO Gassi-Ziel «automatisch» (15.12.2026, Review Charge 67 S1).
--
-- Bisher verlangte dog_walk_goals immer ein Spazier-Ziel (unit not null). Wer auf der
-- Zielseite nur Training, Zughund oder Bewegungstyp änderte, schrieb darum den Richtwert
-- nach Rasse und Alter als eigenes Ziel ins Konto; er folgte Alter und Rasse danach nicht
-- mehr. Neu darf unit leer sein: «kein eigenes Spazier-Ziel, Richtwert verwenden».
--
-- Nur erweiternd: keine bestehende Zeile wird geändert, nichts gelöscht. Die bisherigen
-- Prüfregeln bleiben; ein leeres unit besteht sie (NULL in CHECK = erlaubt). Neue Regel:
-- ohne unit muss target 0 sein. Rechte, Richtlinien (RLS) und Funktionen unverändert.
-- Rückweg: «alter column unit set not null», solange keine Zeile mit leerem unit existiert.
--
-- Reihenfolge: vor der OTA ausführen, die «automatisch» speichert. Ältere App-Stände
-- überspringen eine Zeile ohne unit und zeigen den Richtwert.

alter table public.dog_walk_goals alter column unit drop not null;

alter table public.dog_walk_goals drop constraint if exists dog_walk_goals_auto_chk;
alter table public.dog_walk_goals add constraint dog_walk_goals_auto_chk
  check (unit is not null or target = 0);
