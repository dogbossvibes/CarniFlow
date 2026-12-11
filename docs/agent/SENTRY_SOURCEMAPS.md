# Sentry-Sourcemaps für Production-OTAs

Stand: 2026-12-04

## Wozu?

Fehlerberichte aus der App kommen in Sentry an. Ohne Sourcemaps zeigen sie nur
unlesbare Zeilen aus dem gepackten Bundle. Mit Sourcemaps sieht man Datei, Funktion
und Zeile im echten Code.

## Was passiert automatisch?

- `metro.config.js` nutzt `getSentryExpoConfig`. Damit bekommt jedes Bundle eine
  **Debug-ID**. Über diese ID ordnet Sentry Fehler und Sourcemaps einander zu.
  Release- oder Dist-Angaben braucht es dafür nicht.
- Der Production-OTA-Wrapper (`scripts/update-production.mjs`) lädt nach jedem
  **erfolgreichen** Publish die Sourcemaps der veröffentlichten Plattform hoch
  (Ordner `dist/_expo/static/js/<ios|android>`). Er nutzt das Skript aus
  `@sentry/react-native` (`sentry-expo-upload-sourcemaps`).
- Org, Projekt und Region kommen aus `eas.json` (Profil `production`):
  `SENTRY_ORG=anyvo`, `SENTRY_PROJECT=react-native`, Region aus der DSN
  (`ingest.de.sentry.io` → `https://de.sentry.io/`). Das sind keine Geheimnisse.
- Fehlt der Token oder scheitert der Upload, schreibt der Wrapper nur eine
  **Warnung**. Die OTA ist dann trotzdem live. Nachkontrolle und alle Guards bleiben
  unverändert. Schon im `--dry-run` steht, ob der Upload bereit ist.

## Einmalig: eingeschränkten Token anlegen (macht die Nutzerin)

Agenten legen keinen Token an und tragen keinen ein.

1. In Sentry anmelden (Organisation **anyvo**, Region EU/`de.sentry.io`).
2. **Settings → Developer Settings → Organization Tokens** (bzw. «Auth Tokens»)
   öffnen und **Create New Token** wählen.
   - Name z. B. `eas-ota-sourcemaps`.
   - Ein **Organization Token** hat automatisch nur die Rechte für
     «Source Map Upload» und «Release Creation». Mehr braucht es nicht.
   - Alternative: **Personal Token** (User Auth Token) nur mit
     `project:releases` (oder `project:write`), sonst nichts. Wenn möglich den
     Organization Token nehmen.
3. Den Token einmal kopieren. Sentry zeigt ihn danach nicht mehr an.
   Nirgends sonst ablegen: nicht in Dateien, nicht im Chat, nicht in GitHub.

## Token in EAS hinterlegen (macht die Nutzerin)

Auf expo.dev → Projekt **anyvo** → **Environment variables** → Eintrag
`SENTRY_AUTH_TOKEN` (es gibt ihn schon) bearbeiten oder neu anlegen:

- **Environment:** `production`
- **Wert:** der neue Token
- **Sichtbarkeit (Visibility):** **Sensitive**

Warum «Sensitive» und nicht «Secret»? Ein Eintrag mit der Sichtbarkeit «Secret» ist
**nur auf den EAS-Build-Servern** lesbar. Native Builds können ihn nutzen. Die
Production-OTA läuft aber auf dem Mac. Dort kommt der Wrapper nur an «Sensitive»
(über `eas env:exec production`, der Wert geht nur an den Upload-Prozess und wird
nicht angezeigt). Bei «Secret» meldet der Wrapper eine Warnung und lädt nichts hoch.
Die Expo-Doku empfiehlt ebenfalls «Sensitive».

Der Wrapper prüft nur den **Namen** und die **Sichtbarkeit**, nie den Wert.

Alternative ohne EAS: `SENTRY_AUTH_TOKEN` nur für den OTA-Lauf lokal in der Shell
setzen. Der lokale Wert hat Vorrang.

## Prüfen, ob es klappt

Die Zeile des Wrappers (`✅ Sentry-Sourcemaps hochgeladen.` oder die Warnung) gehört in die
Release-Karte unter «Prüfungen». So ist bei jeder OTA sichtbar, ob der Upload geklappt hat.

1. Vor der OTA: `--dry-run` zeigt
   `Sentry-Sourcemaps nach dem Publish: bereit (Token aus EAS production)`.
2. Nach der OTA: `✅ Sentry-Sourcemaps hochgeladen.`
3. In Sentry: **Settings → Projects → react-native → Source Maps → Artifact Bundles**
   zeigt einen neuen Eintrag mit Debug-IDs.
4. Beim nächsten Fehler aus diesem Update zeigt der Stacktrace echte Dateinamen.

## Stand 2026-12-12

- Ein frischer `expo export` von `main` enthält die Debug-ID im Bundle **und** in der Sourcemap
  (lokal geprüft, Android).
- Lesbare Fehler gibt es nur für Linien, deren Bundle mit `getSentryExpoConfig` gebaut wurde
  (`main` ab #410, z. B. iOS 62 / Android 55). Ältere Kunden-Linien (iOS 60, Android 53/54) melden
  weiterhin «no debug ID» (z. B. REACT-NATIVE-F vom 06.12.).
- Ob der Upload bei den OTAs vom 11.12. lief, ist nicht belegt: die Release-Karten #546/#547
  nennen das Ergebnis nicht. Nächste OTA: Wrapper-Zeile in die Karte übernehmen.

## Grenzen

- Erst Bundles, die mit `getSentryExpoConfig` gebaut wurden, haben eine Debug-ID.
  Ältere OTAs und ältere native Builds bleiben unlesbar.
- Hochgeladen werden nur Sourcemaps des laufenden Publishs (frischer
  `dist`-Export). Ein früherer Upload wird nicht nachgeholt.
