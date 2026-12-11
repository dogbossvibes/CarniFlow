# Universal Links / App Links für Einladungen (vorbereitet, nächster nativer Build)

Stand 11.12.2026, Entscheid der Nutzerin: Jetzt läuft die Einladung über die Webseite
`https://anyvo.app/beitreten#code=…` (PR #529, OTA + Website). Beim **nächsten nativen Build**
sollen dieselben Links die App direkt öffnen. Bis dahin hier nichts davon ausliefern.

## Schon vorbereitet (in main, schadet heute nicht)
- Route `app/beitreten.tsx`: liest die volle URL (`useLinkingURL`, der Code steht im Fragment),
  `codeFromInviteUrl` (joinService.ts) prüft den Code und leitet auf `/groups/join?code=…` weiter.
  Ohne Anmeldung übernimmt `GroupJoinScreen` wie beim `anyvo://`-Link (merkt den Code, dann Login).
- Webseite `legal-web/beitreten.html` bleibt der Rückfall für alle ohne App bzw. alte Builds.

## Beim nativen Build einbauen
1. `app.json`
   - iOS: `"associatedDomains": ["applinks:anyvo.app"]` unter `expo.ios`.
   - Android unter `expo.android`:
     ```json
     "intentFilters": [{
       "action": "VIEW", "autoVerify": true,
       "data": [{ "scheme": "https", "host": "anyvo.app", "pathPrefix": "/beitreten" }],
       "category": ["BROWSABLE", "DEFAULT"]
     }]
     ```
   - Nur in einem Build-PR ändern, nie per OTA erwarten (nativ).
2. Website `legal-web/.well-known/` (vor dem Build-Release live, Vercel):
   - `apple-app-site-association` (ohne Endung, `Content-Type: application/json` per `vercel.json`-Header):
     ```json
     { "applinks": { "details": [{ "appIDs": ["<APPLE_TEAM_ID>.com.anyvo.app"],
       "components": [{ "/": "/beitreten" }] }] } }
     ```
   - `assetlinks.json`:
     ```json
     [{ "relation": ["delegate_permission/common.handle_all_urls"],
        "target": { "namespace": "android_app", "package_name": "com.anyvo.app",
          "sha256_cert_fingerprints": ["<SHA256 App-Signaturschlüssel aus Play Console>"] } }]
     ```
   - Team-ID: Apple Developer › Membership. SHA-256: Play Console › App-Integrität › App-Signatur
     (der Schlüssel von Google, nicht der Upload-Schlüssel). Beide sind öffentlich, aber nicht im Repo bekannt.
   - CSP/Header-Test `legal-web/__tests__/securityHeaders.test.ts` mitprüfen.
3. Prüfen auf dem Gerät: Link in WhatsApp antippen → App öffnet «Gruppe beitreten» mit Code;
   ohne App → Webseite; altes `anyvo://` → weiter ok.

## Grenzen
- iOS öffnet Universal Links nicht, wenn man den Link in Safari selbst eintippt oder auf derselben
  Domain klickt; dann bleibt die Webseite mit «In ANYVO öffnen». Das ist gewollt als Rückfall.
- Fragment (#) bleibt: der Code geht weiterhin nicht an den Server.
