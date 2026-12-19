/** Welche Aufnahme läuft. Je Art höchstens eine Anzeige gleichzeitig. */
export type SessionActivityKind = 'lauf' | 'legen' | 'suche';

/** Fest für die ganze Aufnahme. */
export interface SessionActivityStartInput {
  kind: SessionActivityKind;
  /** Kennung der Aufnahme (nur zur Zuordnung, keine Kontodaten). */
  sessionKey: string;
  /** Ziel beim Antippen, z. B. anyvo://zughund/run. */
  deepLinkUrl: string;
  /** Android: Name des Benachrichtigungskanals (lokalisiert). */
  channelName: string;
}

/**
 * Was angezeigt wird. Alle Texte kommen fertig formatiert und übersetzt aus der App;
 * die native Seite rechnet nichts und speichert nichts.
 */
export interface SessionActivityContent {
  /** «Canicross · Yam» */
  title: string;
  /** Grosse Zahl, z. B. «2,37». */
  value: string;
  /** Einheit neben der Zahl, z. B. «km». */
  unit: string;
  /** Rechts unter der Zeit, z. B. «5:12 /km». */
  side: string;
  /** Zusatzzeile, z. B. «km 3 läuft» oder «Gegenstände 1/3». */
  detail: string;
  /** Kurztext für Dynamic Island bzw. Android-Chip (≤ 7 Zeichen ideal), z. B. «2,37 km». */
  chip: string;
  /** Laufende Zeit in Sekunden (ohne Pausen). */
  elapsedS: number;
  /** Fertig formatierte Zeit, wird bei Pause statt der laufenden Uhr gezeigt. */
  elapsedText: string;
  paused: boolean;
  /** «Pausiert» */
  pausedLabel: string;
  /** 0…1, oder -1 ohne Fortschrittsbalken. */
  progress: number;
  /** Beschriftung unter dem Balken links/rechts, z. B. «Start» / «Ziel 5 km». */
  progressStart: string;
  progressEnd: string;
  /** Markierungen auf dem Balken (0…1), z. B. km-Punkte oder Gegenstände. */
  points: number[];
  /**
   * Nur Apple Watch (Smart Stack, ab iOS 18): Befehl der Uhr-Taste (Doppeltippen).
   * Fehlt er, zeigt die Uhr keine Taste. Nie «Beenden». Android ignoriert beides.
   */
  watchAction?: Extract<WatchAction, 'item' | 'pause' | 'resume'>;
  /** Übersetzte Beschriftung der Uhr-Taste, z. B. «Gegenstand». */
  watchActionLabel?: string;
}

/**
 * Feste Befehle der Uhr-Taste (Live-Aktivität) und der Steuerelemente (Kontrollzentrum,
 * Smart Stack, Action-Taste). Nie Beenden.
 */
export type WatchAction = 'item' | 'pause' | 'resume' | 'pauseToggle' | 'pee' | 'poo';

/** Ereignis, wenn auf der Apple Watch die Taste bzw. Doppeltippen ausgelöst wurde. */
export interface WatchActionEvent {
  action: WatchAction;
  /** Kennung der Aufnahme, zu der die Taste gehörte ('' bei Steuerelementen). */
  sessionKey: string;
}
