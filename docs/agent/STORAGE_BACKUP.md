# Zusatzsicherung Supabase Storage (Fotos, Dokumente, Audio, Videos)

Stand 2026-12-10. Die täglichen Supabase-Backups (Pro-Plan, 7 Tage) sichern nur die
Datenbank. Dateien in Storage-Buckets (Hundefotos, Profilbilder, Dokumente wie
Impfpass, Trainingsfotos, Audio, Videos) sind darin **nicht** enthalten. Diese
Lücke schliesst `scripts/backup-storage.mjs`.

## Was das Skript tut

- Liest alle Buckets und Dateien. In Supabase wird nichts geändert oder gelöscht.
- Lädt nur neue oder geänderte Dateien in einen Ordner **ausserhalb des Repos**
  (das Skript verweigert einen Zielordner im Repo).
- Überschreibt nie: Eine geänderte Datei bekommt eine neue Kopie, die alte bleibt
  als `<name>.alt-<Zeitstempel>` liegen.
- Löscht nie: Verschwindet eine Datei in Supabase, wird die lokale Kopie nach
  `_entfernt/<Datum>/` verschoben. Liefert Supabase plötzlich weniger als die
  Hälfte der lokal vorhandenen Dateien oder schlägt ein Download fehl, wird gar
  nichts verschoben.
- Gibt nur Zahlen je Bucket aus, keine Schlüssel und keine Dateinamen. Das
  Protokoll je Lauf liegt in `_protokoll/` im Zielordner.

## Einmalig einrichten (MASTER II auf dem Mac)

1. Zielordner anlegen, z. B. `~/ANYVO-Sicherung/storage`. Der Mac muss mit
   FileVault verschlüsselt sein; die Time-Machine-Sicherung ebenfalls verschlüsselt.
2. Den Production-Server-Schlüssel **nicht** in eine Datei im Repo legen. Empfohlen:
   im macOS-Schlüsselbund speichern und beim Lauf auslesen:
   ```sh
   security add-generic-password -a anyvo -s anyvo-supabase-service-role -w '<Schlüssel>'
   ```
3. Probelauf (schreibt nichts):
   ```sh
   SUPABASE_URL=https://axkkhyqrjrtbkumaulta.supabase.co \
   SUPABASE_SERVICE_ROLE_KEY="$(security find-generic-password -a anyvo -s anyvo-supabase-service-role -w)" \
   npm run backup:storage -- --target ~/ANYVO-Sicherung/storage --dry-run
   ```
4. Erster echter Lauf: denselben Befehl ohne `--dry-run`. Der erste Lauf lädt alles
   und kann je nach Menge einige Minuten dauern.
5. Täglich automatisch: launchd-Auftrag, der den Befehl aus Schritt 4 einmal pro
   Tag startet (z. B. 03:30). Läuft der Mac nicht, holt der nächste Lauf alles nach.
   Exit-Code 0 = vollständig, 2 = einzelne Dateien fehlgeschlagen (nächster Lauf
   versucht es erneut), 1 = Abbruch (Schlüssel, Verbindung, Zielordner).

## Datenschutz

- Die Sicherung enthält Kundendaten und Gesundheitsdokumente von Hunden. Sie bleibt
  auf dem verschlüsselten Mac und in der verschlüsselten Time-Machine-Sicherung,
  nie in GitHub, Chats oder Cloud-Ordnern ohne Verschlüsselung.
- Die Datenschutzerklärung sollte Sicherungskopien und deren Aufbewahrung nennen.
- Konto-Löschungen: Dateien gelöschter Konten landen in `_entfernt/<Datum>/`.
  Diese Ordner nach einer festgelegten Frist (Vorschlag 30 Tage, analog zur
  Aufbewahrung der Datenbank-Backups festlegen) von Hand löschen. Das Skript
  löscht bewusst nie selbst.

## Wiederherstellen

Nur nach Plan und mit Freigabe der Nutzerin: zuerst den aktuellen Stand sichern,
dann einzelne fehlende Dateien gezielt in den passenden Bucket zurückladen.
Nichts Bestehendes überschreiben.
