// ──────────────────────────────────────────────────────────────────────────

import type { TranslationKey } from '@/i18n';
// Zentrale, datengetriebene Help-Registry — Single Source of Truth für
// Coachmarks, „?"-Hilfe im Screen, Help-Center und „ANYVO kennenlernen".
// Keine Hilfetexte über die Screens verteilt. KEINE KI (Smart Analyse =
// deterministische Auswertung). Reine Daten — keine Persistenz, keine UI.
// ──────────────────────────────────────────────────────────────────────────

export type HelpCategory = 'start' | 'everyday' | 'sports' | 'health' | 'training' | 'tracking' | 'analysis';

export type HelpTopicId =
  | 'home'
  | 'account_security'
  | 'add_dog'
  | 'start_timer'
  | 'document_training'
  | 'start_training'
  | 'track_laying'
  | 'track_segments'
  | 'track_objects'
  | 'track_angles'
  | 'track_gps'
  | 'track_shelly'
  | 'track_search'
  | 'track_handler_distance'
  | 'track_step_calibration'
  | 'smart_analysis'
  | 'recent_sessions'
  | 'gassi_mode'
  | 'activity_rings'
  | 'route_plans'
  | 'weather_card'
  | 'agility'
  | 'ring_sport'
  | 'pulling_sports'
  | 'weight_growth';

export interface HelpTopic {
  id: HelpTopicId;
  title: string;
  shortDescription: string;   // Coachmark-Kurztext (2–4 Sätze / kompakte Zeilen)
  body?: string[];            // Optionale Detailabsätze (Help-Center / „Mehr erfahren")
  category: HelpCategory;
  externalLink?: { url: string; labelKey: TranslationKey; errorKey: TranslationKey };
}

// Reihenfolge/Beschriftung der Kategorien im Help-Center.
export const HELP_CATEGORY_LABEL: Record<HelpCategory, string> = {
  start:    'Schnellstart',
  everyday: 'Alltag',
  sports:   'Sparten',
  health:   'Gesundheit',
  tracking: 'Fährte',
  training: 'Training',
  analysis: 'Analyse',
};
export const HELP_CATEGORY_ORDER: HelpCategory[] = ['start', 'tracking', 'training', 'sports', 'everyday', 'health', 'analysis'];
// Wer im Onboarding «Alltag mit Hund» gewählt hat, sieht Alltag und Gesundheit zuerst.
export const HELP_CATEGORY_ORDER_EVERYDAY: HelpCategory[] = ['start', 'everyday', 'health', 'training', 'sports', 'tracking', 'analysis'];
export function helpCategoryOrder(lifestyle: string | null | undefined): HelpCategory[] {
  return lifestyle === 'alltag' ? HELP_CATEGORY_ORDER_EVERYDAY : HELP_CATEGORY_ORDER;
}

export const HELP_CATEGORY_LABEL_KEY: Record<HelpCategory, TranslationKey> = {
  start: 'help.categoryStart',
  everyday: 'help.categoryEveryday',
  sports: 'help.categorySports',
  health: 'help.categoryHealth',
  tracking: 'help.categoryTracking',
  training: 'help.categoryTraining',
  analysis: 'help.categoryAnalysis',
};

export const HELP_TOPIC_TITLE_KEY: Record<HelpTopicId, TranslationKey> = {
  home: 'help.homeTitle',
  account_security: 'profile.accountSecurity',
  add_dog: 'dog.add',
  start_timer: 'training.startTimer',
  document_training: 'training.document',
  start_training: 'training.start',
  track_laying: 'track.lay',
  track_segments: 'help.trackSegmentsTitle',
  track_objects: 'help.trackObjectsTitle',
  track_angles: 'help.trackAnglesTitle',
  track_gps: 'help.trackGpsTitle',
  track_shelly: 'help.shellyTitle',
  track_search: 'track.search',
  track_handler_distance: 'help.trackHandlerDistanceTitle',
  track_step_calibration: 'help.trackStepCalibrationTitle',
  smart_analysis: 'analyse.cardTitle',
  recent_sessions: 'help.recentSessionsTitle',
  gassi_mode: 'help.gassiTitle',
  activity_rings: 'help.ringsTitle',
  route_plans: 'help.routesTitle',
  weather_card: 'help.weatherTitle',
  agility: 'help.agilityTitle',
  ring_sport: 'help.ringSportTitle',
  pulling_sports: 'help.pullTitle',
  weight_growth: 'help.weightTitle',
};

export const HELP_TOPIC_SHORT_KEY: Record<HelpTopicId, TranslationKey> = {
  home: 'help.homeShort',
  account_security: 'help.accountSecurityShort',
  add_dog: 'help.addDogShort',
  start_timer: 'help.startTimerShort',
  document_training: 'help.documentTrainingShort',
  start_training: 'help.startTrainingShort',
  track_laying: 'help.trackLayingShort',
  track_segments: 'help.trackSegmentsShort',
  track_objects: 'help.trackObjectsShort',
  track_angles: 'help.trackAnglesShort',
  track_gps: 'help.trackGpsShort',
  track_shelly: 'help.shellyShort',
  track_search: 'help.trackSearchShort',
  track_handler_distance: 'help.trackHandlerDistanceShort',
  track_step_calibration: 'help.trackStepCalibrationShort',
  smart_analysis: 'help.smartAnalysisShort',
  recent_sessions: 'help.recentSessionsShort',
  gassi_mode: 'help.gassiShort',
  activity_rings: 'help.ringsShort',
  route_plans: 'help.routesShort',
  weather_card: 'help.weatherShort',
  agility: 'help.agilityShort',
  ring_sport: 'help.ringSportShort',
  pulling_sports: 'help.pullShort',
  weight_growth: 'help.weightShort',
};

export const HELP_TOPIC_BODY_KEYS: Partial<Record<HelpTopicId, TranslationKey[]>> = {
  track_shelly: ['help.shellyBody1', 'help.shellyBody2', 'help.shellyBody3'],
  home: ['help.homeBody1', 'help.homeBody2', 'help.homeBody3'],
  account_security: ['help.accountSecurityBody1', 'help.accountSecurityBody2'],
  track_laying: ['help.trackLayingBody1', 'help.trackLayingBody2'],
  track_angles: ['help.trackAnglesBody1'],
  track_step_calibration: ['help.trackStepCalibrationBody1'],
  gassi_mode: ['help.gassiBody1', 'help.gassiBody2', 'help.gassiBody3'],
  activity_rings: ['help.ringsBody1', 'help.ringsBody2', 'help.ringsBody3'],
  route_plans: ['help.routesBody1', 'help.routesBody2', 'help.routesBody3'],
  weather_card: ['help.weatherBody1', 'help.weatherBody2', 'help.weatherBody3'],
  agility: ['help.agilityBody1', 'help.agilityBody2', 'help.agilityBody3'],
  ring_sport: ['help.ringSportBody1', 'help.ringSportBody2', 'help.ringSportBody3'],
  pulling_sports: ['help.pullBody1', 'help.pullBody2', 'help.pullBody3'],
  weight_growth: ['help.weightBody1', 'help.weightBody2', 'help.weightBody3'],
};

export const HELP_TOPICS: Record<HelpTopicId, HelpTopic> = {
  home: {
    id: 'home',
    title: 'Startbildschirm anpassen',
    shortDescription:
      'Halte eine Karte auf der Startseite lange gedrückt. Im Bearbeiten-Modus verschiebst du Karten oder blendest sie mit – aus. Oben wechselst du zwischen «Karten» und «Liste».',
    body: [
      'Über das Regler-Symbol oben rechts wählst du Raster, Liste oder Kompakt und bis zu 6 Schnellzugriffe.',
      'Alles wird pro Konto gespeichert und lässt sich jederzeit zurücksetzen.',
      'Unter Profil › «Wie lebst du mit deinem Hund?» richtest du die Startseite passend zu Alltag oder Hundesport ein.',
    ],
    category: 'start',
  },
  account_security: {
    id: 'account_security',
    title: 'Konto & Sicherheit',
    shortDescription:
      'Hier siehst du, ob du dich per E-Mail, Google oder Apple anmeldest. E-Mail-Konten können Passwort und E-Mail-Adresse über Supabase Auth ändern.',
    body: [
      'Google- und Apple-Konten verwalten E-Mail und Passwort beim jeweiligen Anbieter.',
      'Beim Zurücksetzen oder Ändern können Bestätigungsmails erforderlich sein.',
    ],
    category: 'start',
  },
  add_dog: {
    id: 'add_dog',
    title: 'Hund hinzufügen',
    shortDescription:
      'Lege zuerst deinen Hund an: Name, Rasse und Geburtsdatum, optional ein Foto. Alles lässt sich später bearbeiten.',
    category: 'start',
  },
  start_timer: {
    id: 'start_timer',
    title: 'Timer starten',
    shortDescription:
      'Starte eine Einheit live per Timer. Nach dem Stoppen kannst du sie direkt dokumentieren.',
    category: 'start',
  },
  document_training: {
    id: 'document_training',
    title: 'Training dokumentieren',
    shortDescription:
      'In drei Schritten: bisherigen Hinweis ansehen, heutige Übungen und Beobachtungen dokumentieren, einen Hinweis fürs nächste Mal speichern. Dauer, Bewertungen und Medien sind optional.',
    category: 'training',
  },
  start_training: {
    id: 'start_training',
    title: 'Training starten',
    shortDescription:
      'Wähle Hund und Disziplin und leg los. ANYVO führt dich durch die Einheit und speichert deine Dokumentation.',
    category: 'training',
  },
  track_laying: {
    id: 'track_laying',
    title: 'Fährte legen',
    shortDescription:
      'ANYVO zeichnet deine Strecke per GPS auf. Während des Legens kannst du Teilstrecken, Gegenstände, Winkel und Abrisse markieren.',
    body: [
      'Tippe „Jetzt starten", sobald dein Startpunkt sitzt.',
      'Die Aufzeichnung läuft auch im Hintergrund weiter.',
    ],
    category: 'tracking',
  },
  track_segments: {
    id: 'track_segments',
    title: 'Teilstrecke',
    shortDescription:
      'Tippe auf TS, um eine Teilstrecke zu starten. Tippe erneut, um sie zu beenden.',
    category: 'tracking',
  },
  track_objects: {
    id: 'track_objects',
    title: 'Gegenstände',
    shortDescription:
      'Tippe auf GS und wähle das Material. Der Gegenstand wird an deiner aktuellen Position gesetzt. Dübel erscheinen als roter Zylinder.',
    category: 'tracking',
  },
  track_angles: {
    id: 'track_angles',
    title: 'Winkel markieren',
    shortDescription:
      'GW = Geschlossener Winkel\nOW = Offener Winkel\nBW = Bodenwinkel\n✕ = Abriss',
    body: ['Tippe während des Legens auf den Winkel-Button und wähle die passende Art.'],
    category: 'tracking',
  },
  track_shelly: {
    id: 'track_shelly',
    title: 'Fährten-Zubehör / Shelly-Button',
    shortDescription: 'Bluetooth-Taster für geplante Fernsteuerung; aktuell nur interne Vordergrund-Empfangsdiagnose.',
    category: 'tracking',
    externalLink: {
      url: 'https://www.shelly.com/de/products/shelly-blu-button-tough-1-zb-black',
      labelKey: 'help.shellyProductLink',
      errorKey: 'help.shellyLinkError',
    },
  },
  track_gps: {
    id: 'track_gps',
    title: 'GPS & Startpunkt',
    shortDescription:
      'Warte auf ein stabiles GPS-Signal und setze den Startpunkt mit „Jetzt starten". So beginnt die Fährte genau dort, wo du stehst.',
    category: 'tracking',
  },
  track_search: {
    id: 'track_search',
    title: 'Fährte absuchen',
    shortDescription:
      'Beim Absuchen führt dich ANYVO entlang der gelegten Fährte und kündigt Winkel, Gegenstände und Abrisse voraus an.',
    category: 'tracking',
  },
  track_handler_distance: {
    id: 'track_handler_distance',
    title: 'Abstand zum Hund',
    shortDescription:
      'Wähle 5 m oder 10 m. ANYVO berücksichtigt diesen Abstand bei Distanz- und Winkelansagen.',
    category: 'tracking',
  },
  track_step_calibration: {
    id: 'track_step_calibration',
    title: 'Persönliche Schrittlänge',
    shortDescription:
      'Kalibriere deine normale Schrittlänge, damit Schrittangaben besser zu dir passen.',
    body: ["Bleibe am Start stehen, bis GPS bereit ist. Starte dann und zähle 50 eigene normale Fährtenschritte auf gerader Strecke. Tippe am Ende auf Fertig und bleibe stehen, bis die Endposition geprüft ist. GPS liefert nur eine Schätzung. Erst «Schrittlänge übernehmen» speichert den Wert; Abbruch oder eine ungeeignete Messung ändern nichts."],
    category: 'tracking',
  },
  smart_analysis: {
    id: 'smart_analysis',
    title: 'Smart Analyse',
    shortDescription:
      'ANYVO wertet deine dokumentierten Trainingsdaten deterministisch aus und zeigt dir Muster und Hinweise.',
    category: 'analysis',
  },
  recent_sessions: {
    id: 'recent_sessions',
    title: 'Letzte Einheiten & Auswertung',
    shortDescription:
      'Deine zuletzt erfassten Einheiten auf einen Blick. Tippe eine Einheit an, um Details und Auswertungen zu sehen.',
    category: 'analysis',
  },
  gassi_mode: {
    id: 'gassi_mode',
    title: 'Gassi-Modus',
    shortDescription:
      'Auf der Startseite tippst du auf «Gassi starten». ANYVO misst Zeit und Strecke für bis zu 4 Hunde. Über «Hunde ▾» wählst du, wer mitkommt; die Wahl gilt auch fürs nächste Mal.',
    body: [
      'Unterwegs markierst du Pipi und Kot, wenn du willst. Lange drücken entfernt die letzte Markierung. Zum Beenden hältst du «Halten zum Beenden» gedrückt.',
      'Spaziergänge zählen nur als Training, wenn du das beim Spaziergang einschaltest, und brauchen kein Kontingent. Spaziergang vergessen aufzuzeichnen? In der Gassi-Übersicht tippst du auf «Spaziergang nachtragen» und gibst Hunde, Tag, Start und Dauer ein, freiwillig auch Strecke, Pipi/Kot und eine Notiz. Er zählt fürs Wochenziel, aber nicht für die Gassi-km-Abzeichen. Antippen in der Liste öffnet ihn zum Bearbeiten.',
      'ANYVO speichert die ganze Strecke, sichtbar nur für dich. Antippen eines Spaziergangs zeigt ihn auf der Karte; dort kannst du ihn auch mit «Als Training zählen» als Training werten. Willst du keine Strecke speichern, wähle unter «Ziele» › «Route speichern» «Nur Zeit + km».',
    ],
    category: 'everyday',
  },
  activity_rings: {
    id: 'activity_rings',
    title: 'Aktivitätsringe und Ziele',
    shortDescription:
      'Auf der Gassi-Karte hat jeder Hund Ringe für diese Woche: Spazieren, Training und Zughundesport. Tippe auf einen Hund für Details und auf «Ziele», um sie zu ändern.',
    body: [
      'Bei «Wie aktiv ist …?» wählst du eher ruhig, mittel oder sehr aktiv. ANYVO setzt dann einen Richtwert, den du anpassen kannst. Das ist keine tierärztliche Empfehlung.',
      'Training und Zughundesport stehen auf «Automatisch»: Der Ring erscheint, sobald dein Hund das in den letzten 8 Wochen gemacht hat. Mit «Aus» blendest du ihn aus.',
      'Auf Wunsch erinnert dich ANYVO am Sonntag um 10 Uhr, wenn ein Hund unter 70 % liegt.',
    ],
    category: 'everyday',
  },
  route_plans: {
    id: 'route_plans',
    title: 'Strecke planen',
    shortDescription:
      'Zeichne eine Runde vorher auf der Karte und sieh, wie lang sie ist und wie lange du ungefähr brauchst. Du öffnest das über «Strecke planen und ausmessen» im Zughundesport oder auf der Gassi-Karte über das Karten-Symbol.',
    body: [
      'Tippe auf die Karte, um Punkte zu setzen. Halte einen Punkt gedrückt und ziehe ihn, um ihn zu verschieben. Oben suchst du eine Adresse oder einen Ort.',
      '«Runde schliessen» führt zurück zum Start, «Hin & zurück» verdoppelt die Strecke.',
      'Strecken sind nur auf diesem Gerät gespeichert. Beim Start wählst du freiwillig eine aus; gezählt wird immer die Strecke, die du wirklich gehst.',
    ],
    category: 'everyday',
  },
  weather_card: {
    id: 'weather_card',
    title: 'Wetter-Karte',
    shortDescription:
      'Die Karte «Wetter» auf der Startseite zeigt mit einer Ampel, wie gut das Wetter heute für draussen ist. Darunter stehen Teile für deine Sparten: Fährte (auch bei IGP), Mantrailing und Zughundesport.',
    body: [
      'Welche Teile erscheinen, richtet sich nach Profil › «Meine Sparten».',
      'Die Werte sind ein Hinweis, keine Garantie und keine tierärztliche Empfehlung. Beim Zughundesport gelten die Richtwerte der IFSS-Rennregeln.',
      'Ausschalten kannst du die Karte unter Profil › Fährten › «Wetter anzeigen». Dann ruft ANYVO dafür kein Wetter ab.',
    ],
    category: 'everyday',
  },
  agility: {
    id: 'agility',
    title: 'Agility',
    shortDescription:
      'Im Tab Training unter «Meine Sparten» öffnet «Agility» die eigene Seite. Wähle, was ihr übt, und tippe auf «Lauf starten». Die Stoppuhr startest du, sobald dein Hund losläuft.',
    body: [
      'Fehler, Verweigerungen und Slalom-Fehler zählst du mit einem Tipp. Lange drücken nimmt einen Fehler zurück.',
      'Nach den Läufen tippst du auf «Training abschliessen». Die Trainingsdoku ist dann schon mit Dauer und Läufen ausgefüllt.',
      'Bestzeit, fehlerfreie Läufe und den häufigsten Fehler siehst du unter «Ganzer Fortschritt».',
    ],
    category: 'sports',
  },
  ring_sport: {
    id: 'ring_sport',
    title: 'Obedience und Mondioring',
    shortDescription:
      'Im Tab Training unter «Meine Sparten» haben Obedience und Mondioring eigene Seiten nach den aktuellen Prüfungsordnungen. Wähle Klasse oder Kategorie und dann einzelne Übungen oder eine Probe-Prüfung.',
    body: [
      'Bei Obedience wählst du das Regelwerk: Schweiz (SKG), Deutschland (VDH) oder FCI international. Mondioring folgt dem FCI-Reglement.',
      'Du bewertest jede Übung mit Punkten. «Training abschliessen» öffnet die Trainingsdoku mit Dauer, Übungen und Punkten.',
      'Für den Aufstieg in die nächste Klasse zählen die Prüfungen im Prüfungsbuch.',
    ],
    category: 'sports',
  },
  pulling_sports: {
    id: 'pulling_sports',
    title: 'Zughundesport',
    shortDescription:
      'Im Tab Training unter «Meine Sparten» öffnet «Zughundesport» die Übersicht mit Verlauf und Belastung der letzten 7 Tage. Mit «Lauf starten» wählst du Disziplin, Hunde und Material.',
    body: [
      'Vor dem Start zeigt ANYVO das Laufwetter nach den Richtwerten der IFSS-Rennregeln. Ist es zu warm, fragt die App nach, sperrt aber nie.',
      'Unterwegs siehst du Distanz, Tempo und Höhe, auf Wunsch mit einer Ansage pro Kilometer. Zum Beenden hältst du den Knopf gedrückt.',
      'Welches Geschirr passt, erklären ⓘ beim Lauf-Start und die häufigen Fragen.',
    ],
    category: 'sports',
  },
  weight_growth: {
    id: 'weight_growth',
    title: 'Gewicht und Welpenkurve',
    shortDescription:
      'In der Gesundheitsakte deines Hundes tippst du auf das Gewicht. Dort siehst du den Verlauf, den Körperzustand und bei Junghunden die Welpenkurve.',
    body: [
      'Welpenkurve: Wähle die Endgrösse. Bei Rassehunden schlägt ANYVO sie aus dem Rassestandard vor. Danach siehst du bis 2 Jahre das übliche Wachstum gleich grosser Hunde.',
      'Den Wohlfühlbereich legst du selbst fest, zum Beispiel mit deiner Tierärztin oder deinem Tierarzt. Den Körperzustand schätzt du mit Bildern auf einer Skala von 1 bis 9 ein.',
      'Das hilft beim Einordnen und ist keine Diagnose.',
    ],
    category: 'health',
  },
};

// Alle Themen einer Kategorie (in Registry-Reihenfolge).
export function topicsByCategory(cat: HelpCategory): HelpTopic[] {
  return Object.values(HELP_TOPICS).filter((t) => t.category === cat);
}

// „ANYVO kennenlernen" — kurzer geführter Rundgang (kein echtes Training).
export interface TourStep { title: string; text: string }
export const GUIDED_TOUR_KEY: { titleKey: TranslationKey; textKey: TranslationKey }[] = [
  { titleKey: 'help.tourHomeTitle', textKey: 'help.tourHomeText' },
  { titleKey: 'help.tourDogTitle', textKey: 'help.tourDogText' },
  { titleKey: 'help.tourTrainingTitle', textKey: 'help.tourTrainingText' },
  { titleKey: 'help.tourTrackTitle', textKey: 'help.tourTrackText' },
  { titleKey: 'help.tourSearchTitle', textKey: 'help.tourSearchText' },
  { titleKey: 'help.tourAnalysisTitle', textKey: 'help.tourAnalysisText' },
];
// Rundgang für «Alltag mit Hund» (Wahl im Onboarding bzw. Profil).
export const GUIDED_TOUR_EVERYDAY_KEY: { titleKey: TranslationKey; textKey: TranslationKey }[] = [
  { titleKey: 'help.tourHomeTitle', textKey: 'help.tourHomeText' },
  { titleKey: 'help.tourDogTitle', textKey: 'help.tourDogText' },
  { titleKey: 'help.tourGassiTitle', textKey: 'help.tourGassiText' },
  { titleKey: 'help.tourHealthTitle', textKey: 'help.tourHealthText' },
  { titleKey: 'help.tourCareTitle', textKey: 'help.tourCareText' },
  { titleKey: 'help.tourHelpTitle', textKey: 'help.tourHelpText' },
];
export function guidedTourKeys(lifestyle: string | null | undefined) {
  return lifestyle === 'alltag' ? GUIDED_TOUR_EVERYDAY_KEY : GUIDED_TOUR_KEY;
}
export const GUIDED_TOUR: TourStep[] = [
  { title: 'Startbildschirm', text: 'Halte eine Karte lange gedrückt, um deinen Start zu ordnen.' },
  { title: 'Hund',            text: 'Lege zuerst deinen Hund an.' },
  { title: 'Training',        text: 'Starte einen Timer oder dokumentiere eine Einheit.' },
  { title: 'Fährte',          text: 'Lege Fährten mit GPS und markiere Teilstrecken, Gegenstände und Winkel.' },
  { title: 'Absuche',         text: 'Wähle 5 m oder 10 m Abstand zum Hund. ANYVO passt die Hinweise entsprechend an.' },
  { title: 'Smart Analyse',   text: 'ANYVO wertet deine dokumentierten Trainingsdaten deterministisch aus.' },
];

// ── Geführte erste Fährte ────────────────────────────────────────────────
// Schritt-für-Schritt-Hinweise beim ersten Legen und bei der ersten Absuche.
// Reine Daten; Anzeige über components/help/FirstTrackGuide, „gesehen" über
// stores/helpSeen (pro Konto, lokal). Blockiert nie GPS oder Aufzeichnung.
export type HelpGuideId = 'guide_first_lay' | 'guide_first_search';
export type HelpSeenId = HelpTopicId | HelpGuideId;
export const HELP_GUIDE_SEEN_IDS: HelpGuideId[] = ['guide_first_lay', 'guide_first_search'];

/** Knopf in der Steuerleiste, der zum Schritt passt (wird hervorgehoben). */
export type GuideTarget = 'object' | 'angle';
export interface GuideStep { titleKey: TranslationKey; textKey: TranslationKey; target?: GuideTarget }

export const FIRST_LAY_GUIDE: GuideStep[] = [
  { titleKey: 'help.firstLayStartTitle', textKey: 'help.firstLayStartText' },
  { titleKey: 'help.firstLayAngleTitle', textKey: 'help.firstLayAngleText', target: 'angle' },
  { titleKey: 'help.firstLayObjectTitle', textKey: 'help.firstLayObjectText', target: 'object' },
  { titleKey: 'help.firstLayEndTitle', textKey: 'help.firstLayEndText' },
  { titleKey: 'help.firstLayRestTitle', textKey: 'help.firstLayRestText' },
];
export const FIRST_SEARCH_GUIDE: GuideStep[] = [
  { titleKey: 'help.firstSearchTitle', textKey: 'help.firstSearchText' },
];
/** Für das Hilfe-Center: alle Schritte der ersten Fährte am Stück. */
export const FIRST_TRACK_GUIDE_ALL: GuideStep[] = [...FIRST_LAY_GUIDE, ...FIRST_SEARCH_GUIDE];
