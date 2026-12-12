# anyvo-head-gestures (iOS + Android)

Lokales Expo-Modul für **Kopfgesten**: Nicken = Ja, Kopfschütteln = Nein, als dritte Antwort
auf die Rückfrage «… beenden?» der Sprachsteuerung (`VoiceEndConfirm`). Mockup:
Projektordner `kopfgesten/mockup.png` (12.12.2026).

| Plattform | Quelle | Geräte |
| --- | --- | --- |
| iOS | `CMHeadphoneMotionManager` (Core Motion, ab iOS 14; Verbindungsmeldung ab iOS 17) | AirPods 3/4, alle AirPods Pro, AirPods Max, einige Beats |
| Android | dynamischer Sensor `TYPE_HEAD_TRACKER` (37, ab Android 13) | Ohrhörer mit Kopf-Tracking (z. B. Pixel Buds Pro). Android nennt den Sensor «für die interne Nutzung des Systems»: ob eine App ihn sieht, zeigt erst der Gerätetest. Ohne Sensor bleibt der Schalter unsichtbar. |

## Regeln

- Kopfbewegung wird **nur gelesen, solange die Rückfrage offen ist** (max. 5 s), gedrosselt auf ~20 Hz.
- An JS gehen nur drei Winkel relativ zur Kopfhaltung beim Start. Nichts wird gespeichert oder gesendet.
- Die Erkennung läuft in JS (`features/voice/services/headGestureDetector.ts`, mit Tests).
- iOS: Erlaubnis «Bewegung & Fitness» (`NSMotionUsageDescription` in `app.json`). Gefragt wird beim
  Einschalten (oder sobald AirPods verbunden sind), **nie mitten in einer Rückfrage**.
- Android: keine Berechtigung nötig.
- Ohne Modul im Build (alle Builds bis iOS 62 / Android 55, Expo Go, Web, Jest) liefert `index.ts`
  «nicht verfügbar» und die App zeigt nichts davon. Kommt mit dem **nächsten nativen Build**.

## Öffentliche API (`@/modules/anyvo-head-gestures`)

`isHeadGesturesSupported`, `getHeadAuthorizationStatus`, `getHeadphonesConnected`, `watchHeadphoneConnection`,
`requestHeadAccess`, `startHeadMotion`, `stopHeadMotion`, `addHeadMotionListener`, `addHeadphoneConnectionListener`.

## Noch nicht belegt

Swift/Kotlin wurden in der Cloud nicht kompiliert. Erster Beleg: Dev-Build auf dem Mac, dann Gerätetest
mit AirPods (iOS) und, falls vorhanden, Pixel Buds Pro an einem Pixel (Android).
