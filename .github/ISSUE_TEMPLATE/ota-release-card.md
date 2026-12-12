---
name: OTA-Release-Karte
about: Eine Karte pro Production-OTA-Charge (siehe AGENTS.md, „Release-Karte nach jeder Production-OTA“)
title: "OTA JJJJ-MM-TT · <Inhalt> (<Ziele>)"
labels: []
---

> Werte nur aus der tatsächlichen Wrapper-/EAS-Nachkontrolle übernehmen. Öffentliches Repo: keine Kunden-, Personen- oder Zugangsdaten.

## Was Nutzer merken
<!-- Ein bis zwei Sätze in Alltagssprache -->

## Ziele
| Ziel | Runtime | Source-Commit | Update Group ID | Platform Update ID | Status |
|---|---|---|---|---|---|
| iOS 57 | | | | | live |
| Android 49 | | | | | live |
| Android 50 | | | | | live |

## Enthalten
-

## Nicht enthalten
-

## Prüfungen
- Publish je Ziel genau einmal über den Production-Wrapper (`--environment production`)
- Nachkontrolle (Channel, Branch, Environment, Platform, Runtime, IDs, gitCommitHash, Message):
- Sentry-Sourcemaps je Ziel (Wrapper-Ausgabe übernehmen): hochgeladen / Warnung: … / übersprungen: …
- Testweg: Vorher / Nachher
- Gerätetest: offen / bestanden am …

## Vorheriger Stand
<!-- Je Ziel: vorherige Update-ID oder Release-Karte -->

## Belege
-
