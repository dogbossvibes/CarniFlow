import { C } from '@/constants/colors';
import {
  LEGAL_CONTACT_EMAIL, LEGAL_CONTACT_LANGUAGES, LEGAL_EU_POSTAL_ADDRESS,
  LEGAL_PROVIDER_ADDRESS, LEGAL_PROVIDER_NAME,
} from '@/constants/legal';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import {
  ScrollView, StyleSheet, Text,
  TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { openLink } from '@/lib/openLink';
import { useT } from '@/i18n';
import { isEnglishLegal, LEGAL_EN_NOTE, PRIVACY_EN, PRIVACY_EN_UPDATED } from '@/features/legal/legalEn';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

const UPDATED = '17. Dezember 2026';

// Verantwortliche Stelle (revDSG: Identität der verantwortlichen Person).
const CONTROLLER_NAME    = LEGAL_PROVIDER_NAME;
const CONTROLLER_ADDRESS = LEGAL_PROVIDER_ADDRESS;
const CONTACT_EMAIL      = LEGAL_CONTACT_EMAIL;

interface Section {
  title: string;
  body:  string;
}

const SECTIONS: Section[] = [
  {
    title: '1. Verantwortliche Stelle',
    body:  `${CONTROLLER_NAME}\n${CONTROLLER_ADDRESS}\nE-Mail: ${CONTACT_EMAIL}\n\nPostanschrift in der EU:\n${LEGAL_EU_POSTAL_ADDRESS}\n\nWir antworten auf ${LEGAL_CONTACT_LANGUAGES}.\n\nDiese Datenschutzerklärung gilt für die ANYVO-App (iOS und Android) und die Browser-Version von ANYVO (planer.anyvo.app). Sie richtet sich nach dem revidierten Schweizer Datenschutzgesetz (revDSG). Für Nutzer:innen in der EU/im EWR gilt zusätzlich die DSGVO.`,
  },
  {
    title: '2. Welche Daten wir verarbeiten',
    body:  '• Konto: E-Mail-Adresse, optionaler Anzeigename, bei Apple-Anmeldung die von Apple übermittelte Kennung\n• Hunde: Name, Rasse, Geschlecht, Geburtsdatum, Gewicht, Farbe, Sparte/Stufe/Bestwert, Mikrochip-Nr., Tasso-Registrierung, Tierarzt, Impfung, Futter, Foto, Abstammung\n• Trainingseinheiten: Datum, Kategorie, Typ, Trainer, Dauer, Bewertung, Notizen, Fotos, Videos, Sprachnotizen (Audio)\n• Leistungsmetriken: z. B. Motivation, Konzentration, Präzision, Ausdauer, Trieblage, Impulskontrolle\n• Präziser Standort & Fährten: Während einer aktiven Fährten-/Streckenaufnahme werden exakte GPS-Wegpunkte, Marker und die zurückgelegte Route erfasst und gespeichert (nur mit deiner Standort-Berechtigung; Erfassung auch kurz im Hintergrund während laufender Aufnahme)\n• Gassi-Runden (freiwillig): Beginn, Ende, Dauer, Pausen, Distanz, die gewählten Hunde, optionale Pipi-/Kot-Markierungen und – je nach Einstellung – die ganze Route, ausserdem Sparte und Notiz, wenn du einen Spaziergang selbst als Training markierst. Die Route siehst nur du, ANYVO teilt Spaziergänge mit niemandem; mit «Nur Zeit + km» werden weder Route noch Positionen der Markierungen gespeichert. Bei älteren Spaziergängen mit der früheren Einstellung «Ohne Heimzone» bleiben die Punkte in deinen Heimzonen weggelassen. Dazu das Wochenziel je Hund (Minuten oder km), freiwillig der Bewegungstyp für den Richtwert und Wochenziele für Training und Zughundesport und ob du die Sonntags-Erinnerung möchtest\n• Wetter: zur Position werden Temperatur, Wind und Luftfeuchte abgerufen\n• Trainings- und Fährtenwetter (standardmässig an, im Profil abschaltbar): ungefährer Standort, auf etwa 1 km gerundet, ohne Ortsname, Hund oder Fährte\n• Meldungen: Wenn du eine Person oder Nachricht meldest, speichern wir den Grund, deine optionale Notiz, wer wen gemeldet hat und – bei einer gemeldeten Chat-Nachricht – eine Kopie dieser Nachricht und der bis zu 10 Nachrichten davor, bei einem gemeldeten geteilten Erfolg eine Kopie der Karte, bei einem gemeldeten Profilbild einen Verweis auf das Bild. Meldest du per E-Mail, auch ohne Konto, speichern wir deine E-Mail-Adresse, deinen Namen, falls du ihn angibst, und den Inhalt deiner Meldung\n• Profil für Kontakte: welche Angaben du in «Mein Profil» freigibst (Gruppen, Sparten, Hunde, Abzeichen, bestandene Prüfungen)\n• Profilbild (freiwillig): das Bild, das du unter «Profil bearbeiten» aus deinen Fotos wählst oder mit «Foto aufnehmen» direkt mit der Kamera aufnimmst. Die Kamera öffnet sich nur, wenn du das selbst wählst und die Kamera-Erlaubnis erteilst; das aufgenommene Foto wird nicht in deiner Fotos-App gespeichert. Die App verkleinert das Bild vor dem Hochladen auf 512 × 512 Pixel und speichert es neu, dabei fallen Standort- und Kameradaten (EXIF) weg\n• Gruppenchat: Nachrichten, die du im Chat einer Trainingsgruppe schreibst (Text, Anzeigename, Zeitpunkt), ob du eine Nachricht zurückgezogen hast oder die Gruppenleitung sie ausgeblendet hat, und wann du den Chat zuletzt gelesen hast\n• Geteilte Erfolge: was du selbst teilst (Abzeichen mit Stufe; bestandene Prüfung mit Art, Stufe und Datum, Punkte und Prädikat nur, wenn du sie einschaltest; Meilensteine wie «50. Training»), dazu optional Hundename und ein kurzer Text, wem du es zeigst (Kontakte oder eine Trainingsgruppe), wer eine «Pfote» gegeben hat und wann du die Neuigkeiten zuletzt angesehen hast. Nie Orte, Fährten, Wetter, Notizen oder Fotos\n• Notfallkarte (freiwillig): was du dafür einschaltest (z. B. Rasse, Gewicht, Allergien, Medikamente, Tierarzt, Notfallkontakt, Chipnummer), wie lange die Karte gilt und wann der Link zuletzt geöffnet wurde. Wer den Link oder QR-Code hat, sieht diese Angaben ohne Konto; Adresse, Nachname und E-Mail stehen nie darauf. Schaltest du den Vermisst-Modus ein, zeigt die Karte zusätzlich die Telefonnummer, die ungefähre Gegend (nur Text, kein Standort) und den Hinweis, die du selbst eingibst, mit Beginn und Ende. Er schaltet sich nach 14 Tagen von selbst aus und ist jederzeit abschaltbar; danach sind diese Angaben nicht mehr sichtbar, bleiben aber für das nächste Mal gespeichert\n• Mitteilungen: Push-Token (Gerätekennzeichen), nur wenn du Mitteilungen erlaubst\n• Abo/Käufe: Kauf- und Abo-Status (über RevenueCat)\n• Partner-Vorteile: Die App zeigt Rabattcodes von Partnern (z. B. Pokusa for Health) und öffnet nur auf deinen Tipp hin deren Webseite. ANYVO übermittelt dabei keine Angaben zu dir; der Link enthält nur die Kennzeichnung, dass er aus ANYVO kommt (utm_source=anyvo) und von welcher Stelle der App, z. B. dem Tipp nach dem Training (utm_content). Was du im Shop eines Partners eingibst, regelt dessen Datenschutzerklärung. Ob du Partner-Tipps schon gesehen oder ausgeblendet hast, merkt sich nur dein Gerät\n• Vereins-Abo: Zahl der Plätze, Laufzeit, Kündigungsstatus und Store-Produkt des Vereins-Abos sowie der beim Kauf gewählte Gruppenname; an RevenueCat übermitteln wir dafür zusätzlich die interne Kennung der Trainingsgruppe (keine Namen von Mitgliedern)\n• Absturz-/Fehlerberichte: technische Diagnosedaten zur Fehlerbehebung (in der App standardmässig aktiv, im Profil jederzeit deaktivierbar; in der Browser-Version nicht eingesetzt)\n• Nutzungsstatistik (freiwillig, standardmässig aus, nur nach deinem «Ja» in der App): anonyme Ereignisse wie «App geöffnet», geöffneter Bereich (z. B. Training), Schritt der Einführung, Abo-Seite gesehen, Kauf abgebrochen, Fährte gelegt oder Absuche gestartet, Partnercode kopiert oder Partner-Shop geöffnet, «Code einlösen» angetippt, jeweils nur mit Tag, iOS/Android, App-Version und Sprache. Ohne Konto, Geräte-ID, Uhrzeit, Inhalte oder Standort; die App überträgt sie ohne Anmeldung, damit sie auch technisch keinem Konto zugeordnet werden\n\nWir nutzen KEINE Werbe-Tracking- oder Profiling-SDKs zu Werbezwecken.',
  },
  {
    title: '3. Zwecke und Rechtsgrundlagen',
    body:  '• Bereitstellung der App- und Tracking-Funktionen — zur Vertragserfüllung\n• Standorterfassung, Mitteilungen, Mikrofon/Sprachnotizen, geteilte Einheiten — auf Grundlage deiner Einwilligung (jederzeit widerrufbar)\n• Smart Coach / Smart Analyse — regel- und statistikbasierte Auswertung deiner dokumentierten Trainingsdaten (u. a. Trainingshäufigkeit, Dauer, Disziplinverteilung, Bewertungen, Trends, Pausen); es werden hierfür keine Daten an externe KI-/LLM-Anbieter übermittelt — zur Vertragserfüllung\n• Audio-/Sprachnotizen — Speicherung über Supabase Storage; eine automatische externe Transkription findet nicht statt (keine Übermittlung an OpenAI oder andere Transkriptionsanbieter) — auf Grundlage deiner Einwilligung\n• Sprachsteuerung beim Fährtenlegen und bei der Absuche, beim Zughund-Lauf, beim Mantrailing, beim Spaziergang und im laufenden Training (freiwillig, standardmässig aus) — kurze Befehle wie «Winkel links», «Gegenstand gefunden», «Pause» oder «Ende» werden mit der Spracherkennung des Betriebssystems erkannt. Ist auf dem Gerät ein deutsches Sprachpaket installiert, erfolgt die Erkennung offline auf dem Gerät; sonst wird das Audio während des Zuhörens an Apple (iOS) bzw. Google (Android) übermittelt. ANYVO speichert, überträgt und protokolliert weder Audio noch erkannten Text, nur den daraus gesetzten Winkel, Gegenstand oder Fund bzw. die Pause oder das Ende der Aufnahme. Zugehört wird nur, solange die Aufnahme bzw. das Training läuft und ANYVO im Vordergrund offen ist — auf Grundlage deiner Einwilligung (Mikrofon- und Spracherkennungs-Erlaubnis, jederzeit widerrufbar)\n• Kopfgesten bei der Sprachsteuerung (freiwillig, standardmässig aus) — mit kompatiblen Ohrhörern (z. B. AirPods; auf Android Ohrhörer mit Kopf-Tracking ab Android 13) kannst du eine Rückfrage wie «Fährte beenden?» mit Nicken oder Kopfschütteln beantworten. Dafür liest ANYVO die Kopfbewegung nur, solange die Rückfrage offen ist (höchstens 5 Sekunden). Die Auswertung erfolgt ausschliesslich auf dem Gerät; ANYVO speichert, überträgt und protokolliert keine Bewegungsdaten. Es werden keine Personen erkannt oder identifiziert — auf Grundlage deiner Einwilligung (Schalter «Kopfgesten», auf iOS zusätzlich die Erlaubnis «Bewegung & Fitness», jederzeit widerrufbar)\n• Trainings- und Fährtenwetter — Einschätzung, ob das Wetter zum Training, zum Fährten, zum Mantrailing und zum Zughundesport passt (Ampel und bestes Zeitfenster). Welche Sparten-Teile erscheinen, richtet sich nach den Sparten, die du im Profil unter «Meine Sparten» eingeschaltet hast; dafür wird nichts übermittelt. Dazu wird der auf etwa 1 km gerundete Standort über einen ANYVO-Server an MET Norway gesendet; MET erhält weder deine IP-Adresse noch dein Konto. Die letzte Vorhersage bleibt nur auf deinem Gerät gespeichert — auf Grundlage deiner Einwilligung (Standort-Erlaubnis; im Profil unter «Wetter anzeigen» abschaltbar)\n• Stabilität und Sicherheit (Absturzberichte) — berechtigtes Interesse\n• Gassi-Modus — Spaziergänge festhalten, Wochenziel je Hund anzeigen, Abzeichen berechnen und bei Wärme ab 25 °C einen Hinweis geben (dafür Wetter wie beim Trainingswetter über MET Norway, Standort auf etwa 1 km gerundet). Ein Spaziergang zählt nur dann als Training und fliesst nur dann in Trainingsauswertungen ein, wenn du ihn selbst als Training markierst. Die freiwillige Erinnerung am Sonntag ist eine lokale Mitteilung, die nur auf deinem Gerät geplant wird. Die App macht keine Gesundheitsaussagen zu deinem Hund — Standort im Hintergrund nur während eines laufenden Spaziergangs auf Grundlage deiner Einwilligung, im Übrigen zur Vertragserfüllung\n• Nutzungsstatistik — um zu verstehen, welche Bereiche genutzt werden und wo der Einstieg hakt, und ANYVO danach zu verbessern. (a) Anonyme App-Ereignisse nur mit deiner Einwilligung: Die App fragt einmal (in der Einführung bzw. auf «Start»), im Profil unter «Nutzungsstatistik teilen» jederzeit widerrufbar. Vor deinem «Ja» verlässt nichts das Gerät; beim Abschalten werden noch nicht gesendete Ereignisse gelöscht. (b) Zusätzlich werten wir bereits gespeicherte Angaben (Zeitpunkt der Registrierung, Anlegen von Hunden, Trainings, Fährten und Gesundheitseinträgen, Abo-Status) ausschliesslich zu Summen und Prozenten aus, z. B. wie viele neue Konten in der ersten Woche ein Training anlegen. Dafür wird nichts Neues erfasst und nichts von deinem Gerät gelesen, Gruppen unter 5 Konten werden nicht ausgewiesen, und die Ergebnisse sieht nur das ANYVO-Team — berechtigtes Interesse (Verbesserung der App); du kannst jederzeit per E-Mail widersprechen. Beides läuft über Supabase (Speicherung in der EU), ohne weitere Anbieter\n• Trainer-Betreuung: Markierst du eine Einheit als „geteilt", kann deine verbundene Trainer:in sie inkl. Übungen, Notizen, Medien und Hundenamen einsehen und kommentieren. Pro Einheit widerrufbar; Verbindung jederzeit trennbar.\n• Meldungen und Blockieren — um Belästigung, Spam und Verstösse gegen die Nutzungsbedingungen zu prüfen und die Nutzer:innen zu schützen. Die gemeldete Person erfährt nicht, wer sie gemeldet hat. Nach dem Blockieren kann im gemeinsamen Chat niemand mehr schreiben; der bisherige Verlauf bleibt für beide lesbar — berechtigtes Interesse (Sicherheit der Nutzer:innen)\n• Entscheide nach Meldungen — trifft das ANYVO-Team eine Massnahme (z. B. einen Inhalt ausblenden oder ein Konto sperren), halten wir Art, Grund und Begründung fest, um die betroffene Person zu informieren und einen Widerspruch prüfen zu können. Entscheide trifft ein Mensch, kein automatisches System — berechtigtes Interesse und rechtliche Pflichten (u. a. EU-Gesetz über digitale Dienste, DSA)\n• Profil für Kontakte — standardmässig ist alles aus. Was du einschaltest, sehen nur deine bestätigten Kontakte und Personen in einer gemeinsamen aktiven Trainingsgruppe, nicht blockierte Personen und keine Öffentlichkeit. Bei Hunden sind das Name, Rasse, Geburtsjahr und Sparte, bei Prüfungen nur bestandene (höchstens 10). Jeder Schalter ist jederzeit abschaltbar — auf Grundlage deiner Einwilligung\n• Profilbild — standardmässig keins. Ein hochgeladenes Bild sehen nur du, deine bestätigten Kontakte und Trainer:innen sowie Personen in einer gemeinsamen aktiven Trainingsgruppe, nicht blockierte Personen und keine Öffentlichkeit; bei der Suche nach Benutzernamen erscheint es nicht. Es liegt in einem nicht öffentlichen Speicher und wird nur über Links geladen, die nach einer Stunde ablaufen. Du kannst es jederzeit ändern oder entfernen — auf Grundlage deiner Einwilligung\n• Gruppenchat — Austausch innerhalb einer Trainingsgruppe. Die Nachrichten sehen nur die Gruppenleitung und die aktiven Mitglieder; wer die Gruppe verlässt, sieht den Chat nicht mehr. Personen, die einander blockiert haben, sehen die Nachrichten der anderen Person nicht. Die Gruppenleitung kann Nachrichten für alle ausblenden. Mitteilungen zu neuen Nachrichten enthalten den Gruppennamen, den Namen der schreibenden Person und den Anfang der Nachricht; sie sind im Chat abschaltbar — zur Vertragserfüllung\n• Geteilte Erfolge — nur was du pro Eintrag selbst teilst. Sehen kann es nur die gewählte Zielgruppe: deine bestätigten Kontakte oder die Leitung und die aktiven Mitglieder einer Trainingsgruppe, nie blockierte Personen und keine Öffentlichkeit. Jede Karte kannst du jederzeit zurückziehen. Für neue Karten gibt es keine Mitteilung; eine Zusammenfassung der Pfoten höchstens einmal am Tag und nur, wenn du sie einschaltest — auf Grundlage deiner Einwilligung\n• Mitteilungen, Umfragen, Absagen und Kurse in Trainingsgruppen — die Gruppenleitung und Trainer:innen können im Gruppenchat Mitteilungen senden und anheften, auch an mehrere ihrer Gruppen zugleich, Trainingstage absagen, Terminumfragen und Mini-Umfragen starten und bei Kursen die Anwesenheit (anwesend, entschuldigt, abwesend) festhalten. Gespeichert werden Titel, Text, Absender:in, Zeitpunkt, wie lange etwas angeheftet ist und an wie viele Gruppen es ging (ohne Gruppennamen); bei Terminumfragen deine Antworten (Ja/Evtl./Nein), Zusagen und dein Platz auf der Warteliste, bei Mini-Umfragen deine Stimme. Wie viele eine Mitteilung gelesen haben, sehen nur die absendende Person, die Gruppenleitung und die Trainer:innen, und nur als Zahl, ohne Namen. Bei Terminumfragen sehen andere Eingeladene nur Zahlen; Namen nur, wenn die Trainer:in das einschaltet, und dann nur aus einer gemeinsamen Gruppe. Mini-Umfragen sind standardmässig anonym: Dann sieht niemand, wer wie abgestimmt hat; sonst sehen Mitglieder nur Namen aus der eigenen Gruppe. Deine Anwesenheit sehen nur du sowie die Gruppenleitung und die Trainer:innen deiner Gruppe; eine Kursbestätigung erstellst und teilst du selbst. Stellt die Leitung bei einem Trainingstag eine Erinnerung ein (1 Stunde bis 2 Tage vorher), bekommen Mitglieder, die nicht abgesagt haben, zu diesem Zeitpunkt eine Push mit Titel, Gruppe und Uhrzeit, ohne Treffpunkt; sie ist unter den Mitteilungen zu Trainingstagen abschaltbar. Gibt die Leitung Trainingstage mit Anmeldung aus, speichern wir, ob du angemeldet, auf der Warteliste oder abgemeldet bist, und deinen Platz auf der Warteliste. Wer angemeldet ist, sehen nur die Gruppenleitung und die Trainer:innen; andere Mitglieder sehen nur die Anzahl. Bei Terminen mit Anmeldung bekommen nur Angemeldete die Erinnerung. Leitung und Trainer:innen können Mitteilungen, Trainingstage und Anwesenheit auch in der Browser-Version von ANYVO bearbeiten; dort sehen sie dieselben Daten wie in der App und nur von Gruppen, die sie leiten oder betreuen. Mitteilungen dazu kommen per Push und sind im Chat abschaltbar; zwischen 21 und 7 Uhr (Schweizer Zeit) halten wir den Push zurück und stellen ihn um 7 Uhr zu — zur Vertragserfüllung',
  },
  {
    title: '4. Drittanbieter / Auftragsbearbeiter',
    body:  '• Supabase (Supabase Inc., USA) — Authentifizierung, Datenbank, Dateispeicher (Fotos, Videos, Sprachnotizen). Übertragung verschlüsselt; Speicherung in der EU (Region Irland).\n• MET Norway (Meteorologisk institutt, Norwegen/EWR) — Wettervorhersage für das Trainings- und Fährtenwetter und das Wetter beim Legen einer Fährte oder Ablenkung; übermittelt wird nur der auf etwa 1 km gerundete Standort, über einen ANYVO-Server (Supabase), ohne IP-Adresse und Konto. Wetterdaten: MET Norway, Lizenz CC BY 4.0.\n• RevenueCat (USA) — Abwicklung/Verwaltung von Abos und Käufen.\n• Sentry (Functional Software Inc., USA; Datenspeicherung in der EU/Deutschland) — Absturz-/Fehlerdiagnose in der App; dort deaktivierbar.\n• Apple — Anmeldung mit Apple, Push (APNs), Kaufabwicklung im App Store, Spracherkennung der Sprachsteuerung auf iOS (sofern nicht offline auf dem Gerät). Google (FCM) für Push auf Android; Spracherkennung der Sprachsteuerung auf Android (sofern nicht offline auf dem Gerät).\n• Expo (USA) — Zustellung von Push-Mitteilungen (Push-Token).\n• Geoapify (KEPTAGO LTD, Zypern/EU; Server in Deutschland und Finnland, Verbindung über das Netz von Cloudflare) — Adress- und Ortsvorschläge für Deutschland, Österreich und Nachbarländer, Daten von OpenStreetMap. Übermittelt wird nur der eingegebene Suchtext und technisch deine IP-Adresse, ohne Konto, Hundedaten oder Standort.\n• Vercel (Vercel Inc., USA) — Hosting der Website anyvo.app und der Browser-Version von ANYVO (planer.anyvo.app). Beim Aufruf verarbeitet Vercel technisch nötige Zugriffsdaten (IP-Adresse, Zeitpunkt, aufgerufene Adresse, Browserangaben) in Server-Protokollen, um die Seiten auszuliefern und vor Missbrauch zu schützen. Die Browser-Version setzt keine Werbe- oder Analyse-Cookies; sie speichert nur die Anmeldung im Speicher deines Browsers, bis du dich abmeldest.',
  },
  {
    title: '5. Bekanntgabe ins Ausland',
    body:  'Einige Anbieter (u. a. Supabase, RevenueCat, Apple, Vercel) sind in den USA ansässig oder können Daten dort verarbeiten (Sentry verarbeitet die Diagnosedaten in der EU/Deutschland, das Unternehmen sitzt jedoch in den USA). Die Übermittlung erfolgt auf Basis geeigneter Garantien (EU-Standardvertragsklauseln bzw. Swiss-/EU-US Data Privacy Framework). Auf Wunsch stellen wir Informationen zu den Garantien bereit.',
  },
  {
    title: '6. Standort & Fährten',
    body:  'Die präzise Standorterfassung erfolgt nur, wenn du die Berechtigung erteilst, und nur während einer aktiven Aufnahme. Für das Trainings- und Fährtenwetter liest die App ausserhalb einer Aufnahme nur den ungefähren Standort (auf etwa 1 km gerundet) und speichert ihn nicht auf dem Server. Dabei werden GPS-Wegpunkte und Marker gespeichert, um die Strecke darzustellen und auszuwerten. Du kannst die Berechtigung jederzeit in den Geräteeinstellungen widerrufen; einzelne Aufnahmen lassen sich in der App löschen. Während einer Aufnahme zeigt die App Distanz, Zeit und Fortschritt auf dem Sperrbildschirm (iPhone: Live-Aktivität) bzw. in einer laufenden Mitteilung (Android). Diese Anzeige entsteht nur auf deinem Gerät, enthält keine Wegpunkte und endet mit der Aufnahme; abschalten kannst du sie in den Geräteeinstellungen. Beim Gassi-Modus gilt dasselbe: Standort nur während eines laufenden Spaziergangs, auch kurz im Hintergrund. Gespeichert wird die ganze Route, sichtbar nur für dich; unter «Ziele» › «Route speichern» kannst du «Nur Zeit + km» wählen, dann wird keine Route gespeichert. Einzelne Spaziergänge löschst du in der Gassi-Übersicht, alle zusammen mit deinem Konto.',
  },
  {
    title: '7. Karten',
    body:  '• Normale Karte (z. B. Fährten, Fährtenplaner, Heimzone, Gruppen-Positionen): Die App zeigt die Karte des Betriebssystems, auf iOS Apple Maps, auf Android Google Maps. Dein Gerät lädt die Kartenbilder direkt bei Apple bzw. Google. Dabei erhält der Anbieter deine IP-Adresse und den angezeigten Kartenausschnitt.\n• Offline-Karten (nur wenn du selbst ein Gebiet speicherst): Die Kartenbilder kommen von basemap.de (Bundesamt für Kartographie und Geodäsie, Deutschland). Beim Herunterladen erhält dieser Anbieter deine IP-Adresse und das gewählte Gebiet. Danach zeigt die App die gespeicherten Bilder ohne Internet an.\n• Browser-Version von ANYVO (im Webbrowser): Kartenbilder von swisstopo (Bundesamt für Landestopografie, Schweiz) und basemap.de; die Kartensoftware Leaflet wird von unpkg.com geladen. Auch diese Anbieter erhalten deine IP-Adresse und den angezeigten Kartenausschnitt. Suchst du nach einer Adresse oder einem Ort (z. B. bei «Strecke planen», im Fährtenplaner und Fährtengelände oder in Feldern wie Treffpunkt, Ort und Standort; in der App und im Browser), geht nur der eingegebene Text hinaus, und zwar schon während du tippst (ab zwei Zeichen, auch wenn du in einem solchen Feld freien Text schreibst): an swisstopo für Vorschläge aus der Schweiz und, wo eingerichtet, gleichzeitig an Geoapify für Deutschland, Österreich und Nachbarländer (siehe Abschnitt 4). Wo Geoapify nicht eingerichtet ist, geht der Suchbegriff erst nach Tippen auf «Suchen» an OpenStreetMap (Dienst Nominatim der OpenStreetMap Foundation, Vereinigtes Königreich). Die Anbieter erhalten dabei auch deine IP-Adresse. ANYVO speichert die Suche nicht; gespeichert wird wie bisher nur der Text, den du im Feld übernimmst. Der gesuchte Ort auf einer Karte wird nicht mit der Strecke oder Fährte gespeichert. In der Heimzone gibt es bewusst keine Adresssuche.\n\nNicht übertragen werden dabei dein Konto, deine E-Mail-Adresse, Namen von Hunden sowie deine aufgezeichneten Fährten, Marker und GPS-Wegpunkte. Linien, Marker und dein Standort werden auf deinem Gerät über die Karte gezeichnet.',
  },
  {
    title: '8. Speicherdauer & lokale Daten',
    body:  'Deine Daten werden gespeichert, solange dein Konto aktiv ist. Für die Offline-Nutzung legt die App eine lokale Kopie (u. a. Trainings-/Streckendaten) im geschützten App-Speicher deines Geräts ab; Fotos/Videos/Sprachnotizen liegen vor dem Hochladen kurz lokal vor. Beim Löschen eines Hundes oder des Kontos werden die zugehörigen Daten entfernt.\n\nMeldungen bewahren wir auf, solange wir sie prüfen. Nach dem Abschluss löschen wir die Kopie der gemeldeten Nachrichten und deine Notiz nach einem Monat, die übrige Meldung (Grund, Datum, Ergebnis) nach sechs Monaten, um wiederholte Verstösse erkennen und Beschwerden gegen Entscheide prüfen zu können. Ist eine Meldung für die Abklärung eines ernsten Vorfalls oder für ein Verfahren nötig, bewahren wir sie länger auf, solange dies erforderlich ist. Löschst du dein Konto, wird die Verknüpfung zu deinem Konto aus Meldungen entfernt. Meldungen per E-Mail behandeln wir nach denselben Fristen. Entscheide über Massnahmen samt Begründung löschen wir sechs Monate nach dem Entscheid, ausser sie werden für ein Verfahren weiter benötigt.\n\nNachrichten im Gruppenchat bleiben gespeichert, solange die Gruppe besteht, auch zurückgezogene oder ausgeblendete; diese zeigt die App nicht mehr an, ihr Text bleibt aber für die Prüfung von Meldungen erhalten. Wird die Gruppe gelöscht, werden ihre Nachrichten gelöscht. Löschst du dein Konto, werden die Verknüpfung zu deinem Konto und dein Anzeigename aus deinen Nachrichten entfernt; die Gruppe sieht bei diesen Nachrichten nur noch «Gelöschtes Konto» und den Text.\n\nGeteilte Erfolge bleiben sichtbar, bis du sie zurückziehst. Eine zurückgezogene oder von der Gruppenleitung ausgeblendete Karte zeigt die App nicht mehr an; Hundename und Text löschen wir 30 Tage danach, ausser zur Karte läuft noch eine Meldung. Löschst du dein Konto, werden deine geteilten Erfolge und Pfoten gelöscht.\n\nMitteilungen, Umfragen und Stimmen der Gruppenleitung bleiben wie die Nachrichten im Gruppenchat gespeichert, solange die Gruppe besteht; wird die Gruppe gelöscht, werden sie gelöscht. Die Anwesenheit bei Kursterminen bleibt gespeichert, solange der Trainingstermin besteht. Löschst du dein Konto, werden deine Stimmen in Umfragen der Gruppe, deine Teilnahme an Terminumfragen über Gruppen und deine Anwesenheitseinträge gelöscht.\n\nEntfernst oder ersetzt du dein Profilbild, löschen wir die bisherige Datei. Läuft zu einem Bild eine Meldung, bleibt es bis zum Abschluss der Prüfung erhalten und wird danach gelöscht. Löschst du dein Konto, wird dein Profilbild mitgelöscht.\n\nAnonyme Nutzungsereignisse löschen wir nach 13 Monaten. Weil sie keinem Konto zugeordnet sind, lassen sie sich beim Löschen eines Kontos nicht einzeln entfernen. Die Auswertungen aus bereits gespeicherten Angaben entstehen bei jedem Aufruf neu und werden nicht gespeichert.',
  },
  {
    title: '9. Deine Rechte',
    body:  'Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung, Datenherausgabe/-portabilität sowie Widerruf erteilter Einwilligungen. Eine Kopie deiner Daten (Konto, Hunde, Trainings, Fährten auch als GPX, Gesundheitsakte, Prüfungsbuch, Gruppen, eigene Nachrichten, Fotos, Videos und Dokumente) lädst du jederzeit selbst als ZIP-Datei herunter: in der App unter Profil → «Meine Daten herunterladen», in der Browser-Version über «Meine Daten». Die Datei entsteht auf deinem Gerät bzw. in deinem Browser; ANYVO legt davon keine Kopie auf einem Server ab. In der App bleibt sie höchstens 24 Stunden im Zwischenspeicher der App und wird danach gelöscht. Daten anderer Personen (z. B. deren Nachrichten oder Namen) sind darin nicht enthalten. Weitere Auskünfte erhältst du auf Anfrage per E-Mail. In der App kannst du einzelne Hunde löschen sowie dein Konto inkl. aller Daten dauerhaft entfernen (Profil → „Konto löschen"). Beschwerden kannst du an die zuständige Aufsichtsbehörde richten — in der Schweiz an den EDÖB, in der EU an deine Datenschutzbehörde.\n\nKontakt für Anfragen: ' + CONTACT_EMAIL,
  },
  {
    title: '10. Datensicherheit',
    body:  'Alle Verbindungen sind TLS-verschlüsselt. Passwörter werden niemals im Klartext gespeichert. Der Zugriff auf Daten ist serverseitig durch Row-Level Security (RLS) auf dein Konto beschränkt.',
  },
  {
    title: '11. Kinder und Jugendliche',
    body:  'ANYVO ist ab 16 Jahren nutzbar: Ein eigenes Konto dürfen nur Personen ab 16 Jahren anlegen (siehe Nutzungsbedingungen). Jüngere Personen legen kein eigenes Konto an; ihr Hund und ihr Training können im Konto eines Elternteils oder einer anderen erziehungsberechtigten Person geführt werden, die dann für die Angaben verantwortlich ist.\n\nJugendliche mit 16 und 17 Jahren sind minderjährig, dürfen ANYVO aber selbst nutzen. Wo wir uns auf deine Einwilligung stützen (z. B. Standort, Mitteilungen, Profil für Kontakte, geteilte Erfolge), kannst du sie ab 16 selbst erteilen und jederzeit widerrufen: In der Schweiz entscheiden urteilsfähige Jugendliche selbst über ihre Daten, und in der EU/im EWR liegt das Alter für die eigene Einwilligung bei Online-Diensten je nach Land zwischen 13 und 16 Jahren (Art. 8 DSGVO, z. B. Deutschland 16, Österreich 14). Deine Rechte nach Abschnitt 9 kannst du selbst ausüben.\n\nFür Jugendliche gelten dieselben zurückhaltenden Grundeinstellungen wie für alle: kein Werbe-Tracking, kein Profiling zu Werbezwecken, das Profil für Kontakte ist standardmässig aus, und Erfolge werden nur geteilt, wenn du das selbst tust. In einer Trainingsgruppe sehen die Gruppenleitung, die Trainer:innen und die anderen Mitglieder, meist Erwachsene, deine Nachrichten im Gruppenchat. Trainer:innen und Gruppenleitungen sehen nur, was für das Training in ihrer Gruppe nötig ist, und Mitteilungen der Gruppenleitung kommen nachts nicht als Push.\n\nKostenpflichtige Abos laufen über den App Store bzw. Google Play; dort gelten deren Regeln für Käufe von Minderjährigen.\n\nWenn du als Elternteil glaubst, dass dein Kind unter 16 ein eigenes Konto hat, oder Fragen zu den Daten deines Kindes hast, schreib uns an ' + CONTACT_EMAIL + '. Wir klären dann mit dir, wie es mit dem Konto weitergeht.',
  },
  {
    title: '12. Änderungen & Kontakt',
    body:  'Wesentliche Änderungen dieser Erklärung kündigen wir in der App an; das Datum oben zeigt die letzte Aktualisierung. Fragen zum Datenschutz: ' + CONTACT_EMAIL,
  },
];

export default function PrivacyScreen() {
  const router = useRouter();
  const { locale } = useT();
  // Englisch, Französisch, Italienisch: englische Fassung (massgeblich bleibt die deutsche).
  const en = isEnglishLegal(locale);
  const sections = en ? PRIVACY_EN : SECTIONS;

  return (
    <SafeAreaView style={s.safe} edges={STACK_SCREEN_EDGES}>
      <View style={s.header}>
        <TouchableOpacity style={s.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.headerSub}>{en ? 'LEGAL' : 'LEGAL'}</Text>
          <Text style={s.headerTitle}>{en ? 'Privacy policy' : 'Datenschutz'}</Text>
        </View>
      </View>

      <ScrollView
        style={s.scroll}
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
      >
        <Text style={s.updated}>{en ? `Last updated: ${PRIVACY_EN_UPDATED}` : `Zuletzt aktualisiert: ${UPDATED}`}</Text>
        <Text style={s.intro}>
          {en ? 'This privacy policy describes how ANYVO collects, uses and protects your data.' : `Diese Datenschutzerklärung beschreibt, wie ANYVO deine Daten erhebt, verwendet und schützt.`}
        </Text>

        {en ? <Text style={s.intro}>{LEGAL_EN_NOTE}</Text> : null}

        {sections.map(sec => (
          <View key={sec.title} style={s.section}>
            <Text style={s.sectionTitle}>{sec.title}</Text>
            <Text style={s.sectionBody}>{sec.body}</Text>
          </View>
        ))}

        <TouchableOpacity style={s.webLink} onPress={() => void openLink(en ? 'https://anyvo.app/en/privacy' : 'https://anyvo.app/datenschutz')} activeOpacity={0.7}>
          <Ionicons name="globe-outline" size={15} color={C.accent} />
          <Text style={s.webLinkText}>{en ? 'View on the web: anyvo.app/en/privacy' : 'Im Web ansehen: anyvo.app/datenschutz'}</Text>
        </TouchableOpacity>

        <View style={{ height: 60 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe:   { flex: 1, backgroundColor: C.bg },
  header: {
    flexDirection:   'row',
    alignItems:      'center',
    paddingHorizontal: 20,
    paddingTop:      12,
    paddingBottom:   16,
    gap:             12,
  },
  backBtn: {
    width: 38, height: 38, borderRadius: 12,
    backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border,
    alignItems: 'center', justifyContent: 'center',
  },
  headerSub:   { fontSize: 9, color: C.muted, fontWeight: '700', letterSpacing: 2, marginBottom: 2 },
  headerTitle: { fontSize: 22, color: C.white, fontWeight: '900', letterSpacing: -0.4 },

  scroll:  { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 4 },

  updated: { fontSize: 11, color: C.subtle, marginBottom: 16, fontWeight: '600' },
  intro:   { fontSize: 14, color: C.muted, lineHeight: 22, marginBottom: 28 },

  section: {
    backgroundColor: C.card,
    borderRadius:    16,
    borderWidth:     1,
    borderColor:     C.border,
    padding:         18,
    marginBottom:    12,
  },
  sectionTitle: {
    fontSize:     12,
    color:        C.accent,
    fontWeight:   '800',
    letterSpacing: 0.3,
    marginBottom: 10,
  },
  sectionBody: {
    fontSize:  13,
    color:     'rgba(255,255,255,0.65)',
    lineHeight: 21,
  },
  webLink:     { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingVertical: 14, marginTop: 4 },
  webLinkText: { fontSize: 13, color: C.accent, fontWeight: '700' },
});
