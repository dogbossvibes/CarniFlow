-- ============================================================================
-- 20261212120000_contact_read_heat_goals_commands.sql
-- Datenschutz-Fix (Fehlersuche 05.12.2026): Kontakte lesen Läufigkeit, Ziele und
-- Kommandos eines Hundes nur noch mit ausdrücklicher Freigabe.
--
-- Befund: Die Leseregeln von dog_heat_cycles, dog_heat_phases,
-- dog_heat_observations (Production-Stand, siehe 20261006180000), dog_goals
-- (DOG_HUB_SETUP.sql) und dog_commands (DOG_COMMANDS.sql) prüfen nur
-- «bestätigte Verbindung». Seit 20261111220000_contact_requests.sql sind auch
-- Kontakte (Benutzernamen-Suche, Kontaktcode) bestätigte Verbindungen
-- (connection_type = 'contact'), die «ohne jede Freigabe» starten. Damit konnte
-- jeder Kontakt diese Daten lesen. Für Dokumente wurde dieselbe Lücke in
-- 20261111220000 (can_view_legacy_dog_document) bereits geschlossen; diese
-- Migration zieht die übrigen Tabellen nach demselben Muster nach.
--
-- Neue Regel (nur SELECT):
--   • Eigentümer:in: unverändert.
--   • Bisherige Verbindungsarten (trainer_client, health_contact): unverändert.
--   • Kontakte (connection_type = 'contact'): nur mit Freigabe
--       Läufigkeit  → connection_permissions.view_health
--       Ziele       → connection_permissions.view_dogs
--       Kommandos   → connection_permissions.view_dogs
--
-- Datenwirkung: Keine Zeile wird geändert oder gelöscht. Nur die Leseregel
-- (Policy) wird ersetzt, mit demselben Namen. Schreiben bleibt wie bisher
-- eigentümer-only. Fehlt eine Tabelle in einer Umgebung, wird sie übersprungen.
-- Idempotent: erneuter Lauf ersetzt die Regel durch dieselbe Fassung.
--
-- Anwendung: zuerst Staging; Production NUR mit ausdrücklicher Freigabe.
-- ============================================================================

begin;

do $$
declare
  t record;
begin
  for t in
    select * from (values
      ('dog_heat_cycles',       'dog_heat_cycles_select', 'view_health'),
      ('dog_heat_phases',       'hp_select',              'view_health'),
      ('dog_heat_observations', 'ho_select',              'view_health'),
      ('dog_goals',             'dog_goals_select',       'view_dogs'),
      ('dog_commands',          'dog_commands_select',    'view_dogs')
    ) as v(tbl, policy_name, perm)
  loop
    if to_regclass(format('public.%I', t.tbl)) is null then
      raise notice 'übersprungen (Tabelle fehlt): %', t.tbl;
      continue;
    end if;

    execute format('drop policy if exists %I on public.%I', t.policy_name, t.tbl);
    execute format($f$create policy %I on public.%I for select using (
      owner_id = auth.uid()
      or exists (
        select 1
        from public.connections c
        left join public.connection_permissions p on p.connection_id = c.id
        where c.owner_user_id = %I.owner_id
          and c.connected_user_id = auth.uid()
          and c.status = 'accepted'
          and (c.connection_type <> 'contact' or coalesce(p.%I, false))
      )
    )$f$, t.policy_name, t.tbl, t.tbl, t.perm);
  end loop;
end $$;

commit;
