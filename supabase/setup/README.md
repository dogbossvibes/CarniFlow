# Setup-SQL (historisch)

Diese Dateien lagen bis Dezember 2026 im Repo-Root. Es sind frühere, **manuell** im
Supabase-SQL-Editor ausgeführte Setup- und Migrationsskripte aus der Zeit vor
`supabase/migrations/`.

- Neue Datenbankänderungen gehören **nicht** hierher, sondern als nummerierte Migration
  nach `supabase/migrations/`.
- Diese Dateien **nicht erneut** gegen Production/Staging ausführen, ausser ein Auftrag
  verlangt es ausdrücklich (siehe Kundendatenerhalt in `AGENTS.md`).
- Sie bleiben als Nachweis und für das lokale Prüfzentrum (`scripts/verify-center/db-plan.mjs`)
  erhalten; Tests lesen einzelne Dateien von hier.
