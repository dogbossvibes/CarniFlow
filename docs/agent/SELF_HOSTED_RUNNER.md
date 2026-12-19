# PR-Prüfungen auf dem eigenen Mac (selbst gehosteter Runner)

Stand 2026-12-19. Die Prüfung «ANYVO Quality Gate» läuft nicht mehr auf GitHub-Servern,
sondern auf dem Mac der Nutzerin. Grund: Das Repo ist privat, GitHub schenkt dafür nur
12 $ Rechenzeit im Monat (etwa 2'000 Minuten). Im Dezember 2026 waren es über 6'000 Minuten,
seit 17.12. startete GitHub keine Prüfung mehr. Prüfungen auf dem eigenen Computer sind laut
GitHub gratis und zählen nicht gegen das Guthaben
(https://docs.github.com/en/billing/concepts/product-billing/github-actions).

**Nachtrag 2026-12-19:** Der Workflow wählt selbst. Ist das Repo öffentlich, läuft die Prüfung
gratis auf GitHub-Servern; ist es privat, auf dem Mac. Der Runner darf nur registriert sein,
solange das Repo privat ist.

## Was das heisst

- Ist der Mac aus oder im Ruhezustand, wartet die Prüfung am PR («Queued»), bis er wieder läuft.
  Wartet sie länger als 24 Stunden, bricht GitHub sie ab; dann am PR «Re-run» drücken.
- Es läuft immer nur eine Prüfung gleichzeitig, weitere stellen sich hinten an.
- Der Workflow nutzt keine Secrets, keinen EAS-Token und keine Datenbank.
- Der Runner führt Code aus PRs mit den Rechten des Mac-Benutzers aus. Darum nur solange
  verwenden, wie das Repo **privat** ist und nur die Nutzerin und ihre Claude-Sitzungen PRs
  öffnen. Soll das Repo je öffentlich werden: Runner vorher entfernen (unten).

## Einmal einrichten (etwa 10 Minuten)

1. Auf GitHub das Repo CarniFlow öffnen → **Settings** → links **Actions** → **Runners** →
   grüner Knopf **New self-hosted runner**.
2. Als Betriebssystem **macOS** wählen, als Architektur **ARM64** (Mac mit Apple-Chip M1–M4)
   bzw. **x64** (älterer Intel-Mac).
3. Das Programm **Terminal** öffnen. Die Befehle von der GitHub-Seite der Reihe nach einfügen:
   - Abschnitt **Download**: legt den Ordner `actions-runner` an und lädt das Programm.
     Wichtig: Der Ordner darf **nicht** im Projektordner `canisflow` liegen. Vorher einmal
     `cd ~` eingeben, dann landet er im Benutzerordner.
   - Abschnitt **Configure**: der Befehl `./config.sh --url … --token …`. Alle Fragen mit
     der Eingabetaste bestätigen (Standardwerte reichen). Den letzten Befehl `./run.sh`
     **nicht** ausführen.
4. Damit der Runner im Hintergrund läuft und nach jedem Neustart von selbst startet:
   ```
   ./svc.sh install
   ./svc.sh start
   ```
5. Kontrolle: Auf der GitHub-Seite **Runners** steht der Mac jetzt mit grünem Punkt «Idle».
6. Empfohlen: **Systemeinstellungen → Energie** (bzw. Batterie → Optionen) → «Automatischen
   Ruhezustand bei Netzbetrieb verhindern, wenn das Display aus ist» einschalten.

Node.js 22 lädt der Workflow selbst. Git ist durch die Xcode-Befehlszeilenwerkzeuge schon da.

## Nützliche Befehle (im Ordner `~/actions-runner`)

- Läuft er? `./svc.sh status`
- Anhalten: `./svc.sh stop`, wieder starten: `./svc.sh start`
- Ganz entfernen: `./svc.sh stop`, `./svc.sh uninstall`, dann auf GitHub unter
  Settings → Actions → Runners beim Mac **Remove** wählen und den angezeigten
  Befehl `./config.sh remove --token …` ausführen.

## Zurück auf GitHub-Server

Im Workflow `runs-on` fest auf `ubuntu-24.04` setzen. Bei privatem Repo kostet das nach dem
Gratisguthaben Geld.
