import type { AngleKind } from '@/features/tracking/store/trackingStore';

// Sprachbefehle beim Legen und Suchen (Spec docs/specs/phase2/03-sprachsteuerung.md).
//
// Eigenes, nach Modus getrenntes Befehlsset neben dem bestehenden
// voiceCommandParser (der bleibt unverändert). Nur kurze Äusserungen zählen,
// damit Gespräche am Platz keine Befehle auslösen. Erkannter Text wird nirgends
// gespeichert oder geloggt; nach aussen gehen nur feste Befehlstypen.

// 'run' = Zughund-Lauf, 'trail' = Mantrailing (Legen und Suchen; nur «Ende» + «Ja»),
// 'walk' = Spaziergang (wie 'run', dazu «Pipi» und «Kot»).
// 'training' = laufendes Training (Unterordnung, Agility …): nur Pause, Weiter und «Training beenden» + «Ja».
export type FieldVoiceMode = 'lay' | 'search' | 'run' | 'trail' | 'walk' | 'training';

/** Anzeigeart wie in den Fährten-Einstellungen je Hund (PR #278): Liegen, Sitzen, Stehen, Aufnehmen. */
export type VoiceIndication = 'down' | 'sit' | 'stand' | 'retrieve';

export type FieldCommand =
  | { type: 'CORNER'; angleKind: Extract<AngleKind, 'links' | 'rechts' | 'spitz_links' | 'spitz_rechts'> }
  | { type: 'ARTICLE' }
  | { type: 'DISTRACTION' }
  | { type: 'ARTICLE_FOUND' }
  | { type: 'INDICATION'; indication: VoiceIndication }
  | { type: 'END' }
  | { type: 'CONFIRM' }
  | { type: 'CANCEL' }
  | { type: 'UNDO' }
  /** Zughund-Lauf: pausieren, weiterlaufen, Stand ansagen. */
  | { type: 'PAUSE' }
  | { type: 'RESUME' }
  | { type: 'STATUS' }
  /** Spaziergang: Pipi oder Kot an der aktuellen Stelle markieren. */
  | { type: 'MARK'; mark: 'pee' | 'poo' }
  /** «Winkel» ohne Richtung: nichts setzen, nachfragen. */
  | { type: 'DIRECTION_MISSING' };

/** Längere Äusserungen sind Gespräch, kein Befehl. */
export const FIELD_MAX_WORDS = 5;

export function normalizeUtterance(text: string): string {
  return text.normalize('NFC').toLowerCase()   // Umlaute aus dem Diktat einheitlich
    .replace(/[.,!?;:«»"“”„]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

const LEFT = '(links|lingg|linggs|linkes)';
const RIGHT = '(rechts|rächts|rechte[sr]?)';

type Rule = { match: RegExp; modes: readonly FieldVoiceMode[]; cmd: FieldCommand };
const BOTH = ['lay', 'search'] as const;
const ALL = ['lay', 'search', 'run', 'trail', 'walk', 'training'] as const;
/** Modi, in denen ein kurzes «Ende»/«Stopp» die Rückfrage öffnet. Training nicht: siehe TRAINING_END. */
const END_MODES = ['lay', 'search', 'run', 'trail', 'walk'] as const;
const MOVING = ['run', 'walk'] as const;
/** Pause/Weiter: unterwegs und im Training. */
const PAUSABLE = ['run', 'walk', 'training'] as const;

// Reihenfolge: Spezifisches vor Allgemeinem.
const RULES: readonly Rule[] = [
  { match: /^(rückgängig|rueckgaengig|zurück|zrugg|zrüg|undo)( machen)?$/, modes: BOTH, cmd: { type: 'UNDO' } },
  { match: /^(ja|jaa|jo|joo|genau|bestätigt|bestätige|ok|okay)( ende| beenden)?$/, modes: ALL, cmd: { type: 'CONFIRM' } },
  // Zughund: «weiter» heisst weiterlaufen (bricht eine offene Ende-Rückfrage ebenfalls ab, siehe Controller).
  { match: /^((lauf |training )?(weiter|wiiter|weiterlaufen|fortsetzen)|(lauf|training) weiter)$/, modes: PAUSABLE, cmd: { type: 'RESUME' } },
  { match: /^(nein|nei|nö|abbrechen|weiter)$/, modes: ALL, cmd: { type: 'CANCEL' } },
  { match: /^((fährte |suche |legen |lauf |trail |gassi |spaziergang )?(ende|beenden|fertig|schluss|stopp|stop))$/, modes: END_MODES, cmd: { type: 'END' } },
  // Training: nur mit «Training»/«Einheit» davor. «Fertig!» und «Schluss!» sind im Training oft
  // Auflösekommandos für den Hund und dürfen keine Rückfrage öffnen.
  { match: /^((das )?(training|einheit) (beenden|beände|fertig|ende|abschliessen|stopp|stop)|(beende|stoppe) (das )?(training|einheit))$/, modes: ['training'], cmd: { type: 'END' } },

  // Zughund-Lauf. Bewusst kein «Halt»/«Steh»: das sind Hundekommandos.
  { match: /^((lauf |training )?(pause|pausä|pausieren|pausiere)|pause machen)$/, modes: PAUSABLE, cmd: { type: 'PAUSE' } },
  { match: /^(wie weit|wie weit sind wir|wie weit bin ich|wie lang|wie lange|status|stand|distanz|zwischenstand)$/, modes: MOVING, cmd: { type: 'STATUS' } },

  // Spaziergang: Pipi/Kot markieren (auch Mundart). Bewusst nur kurze Wörter.
  { match: /^(pipi|pippi|bisi|bisle|biseln|pinkeln|pinkelt|pieselt|urin|hat gepinkelt|hat pipi gemacht)( markieren)?$/, modes: ['walk'], cmd: { type: 'MARK', mark: 'pee' } },
  { match: /^(kot|kacka|kacke|gaggi|gagi|häufchen|haufen|hat gemacht|geschäft|hat sein geschäft gemacht)( markieren)?$/, modes: ['walk'], cmd: { type: 'MARK', mark: 'poo' } },

  // Legen
  { match: new RegExp(`^(spitz(winkel)?|spitzer winkel) (nach )?${LEFT}$`), modes: ['lay'], cmd: { type: 'CORNER', angleKind: 'spitz_links' } },
  { match: new RegExp(`^(spitz(winkel)?|spitzer winkel) (nach )?${RIGHT}$`), modes: ['lay'], cmd: { type: 'CORNER', angleKind: 'spitz_rechts' } },
  { match: new RegExp(`^(winkel|ecke) (nach )?${LEFT}$|^${LEFT} ?winkel$|^linkswinkel$`), modes: ['lay'], cmd: { type: 'CORNER', angleKind: 'links' } },
  { match: new RegExp(`^(winkel|ecke) (nach )?${RIGHT}$|^${RIGHT} ?winkel$|^rechtswinkel$`), modes: ['lay'], cmd: { type: 'CORNER', angleKind: 'rechts' } },
  { match: /^(spitz(winkel)?|winkel|ecke)$/, modes: ['lay'], cmd: { type: 'DIRECTION_MISSING' } },
  { match: /^(gegenstand|gegestand|gegenständ|artikel)( (gelegt|setzen|hier))?$/, modes: ['lay'], cmd: { type: 'ARTICLE' } },
  { match: /^(verleitung|fremdfährte)$/, modes: ['lay'], cmd: { type: 'DISTRACTION' } },

  // Suchen
  { match: /^((gegenstand|gegestand|artikel) )?(gefunden|gfunde|funden)$|^(gegenstand|gegestand)$/, modes: ['search'], cmd: { type: 'ARTICLE_FOUND' } },
  { match: /^(anzeige )?(liegt|platz|legt sich|liegen|ligt)$/, modes: ['search'], cmd: { type: 'INDICATION', indication: 'down' } },
  { match: /^(anzeige )?(sitzt|sitz|sitzen|hockt)$/, modes: ['search'], cmd: { type: 'INDICATION', indication: 'sit' } },
  { match: /^(anzeige )?(steht|steh|stehen|staht)$/, modes: ['search'], cmd: { type: 'INDICATION', indication: 'stand' } },
  { match: /^(anzeige )?(aufgenommen|nimmt auf|apportiert|aufnehmen|bringt)$/, modes: ['search'], cmd: { type: 'INDICATION', indication: 'retrieve' } },
];

/** Erkennt einen Befehl für den Modus; alles andere (auch Gespräch) → null. */
export function parseFieldCommand(text: string | null | undefined, mode: FieldVoiceMode): FieldCommand | null {
  if (!text) return null;
  const t = normalizeUtterance(text);
  if (!t || t.split(' ').length > FIELD_MAX_WORDS) return null;
  for (const rule of RULES) if (rule.modes.includes(mode) && rule.match.test(t)) return rule.cmd;
  return null;
}

/** Erkennungshilfe für die Spracherkennung (iOS contextualStrings / Android-Bias). */
export const FIELD_CONTEXT_STRINGS: Record<FieldVoiceMode, readonly string[]> = {
  // «Verleitung» beim Legen bewusst nicht (keine Taste, Entscheid 2026-11-25).
  lay: ['Winkel links', 'Winkel rechts', 'Spitzwinkel links', 'Spitzwinkel rechts', 'Gegenstand', 'Ende', 'Ja', 'Nein'],
  search: ['Gegenstand gefunden', 'Liegt', 'Sitzt', 'Steht', 'Aufgenommen', 'Ende', 'Ja', 'Nein', 'Rückgängig'],
  run: ['Pause', 'Weiter', 'Wie weit', 'Stopp', 'Ja', 'Nein'],
  trail: ['Ende', 'Ja', 'Nein'],
  walk: ['Pipi', 'Kot', 'Pause', 'Weiter', 'Wie weit', 'Stopp', 'Ja', 'Nein'],
  training: ['Pause', 'Weiter', 'Training beenden', 'Ja', 'Nein'],
};

/** Befehle, die die Schalter-Karte vor dem Start zeigt (i18n-Schlüssel, Reihenfolge = Anzeige). */
export const FIELD_COMMAND_HINT_KEYS: Record<FieldVoiceMode, readonly string[]> = {
  lay: ['voiceCmd.cornerLeft', 'voiceCmd.cornerRight', 'voiceCmd.article', 'voiceCmd.end'],
  search: ['voiceCmd.found', 'voiceCmd.indication', 'voiceCmd.end'],
  run: ['voiceCmd.pause', 'voiceCmd.resume', 'voiceCmd.status', 'voiceCmd.stop'],
  trail: ['voiceCmd.end'],
  walk: ['voiceCmd.pause', 'voiceCmd.resume', 'voiceCmd.status', 'voiceCmd.stop'],
  training: ['voiceCmd.pause', 'voiceCmd.resume', 'voiceCmd.endTraining'],
};
