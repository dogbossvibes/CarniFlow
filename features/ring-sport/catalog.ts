// Prüfungsprogramme Obedience und Mondioring für die Sparten-Seiten.
//
// Nur eigene Kurznamen und Zahlen (Koeffizienten, Höchstpunkte) aus den gültigen
// Ordnungen, keine Originaltexte. Quellen und Gültigkeit stehen bei jedem Regelwerk;
// die vierteljährliche Prüfung vergleicht diese Datei mit den aktuellen Fassungen
// (Projektdatei obedience-mondioring/quellen-pruefungsordnungen.md).
//
// IDs sind dauerhaft: Sie stehen in gespeicherten Trainings (track_data). Eine neue
// Fassung bekommt neue IDs, alte bleiben lesbar (Kundendatenerhalt).

export type RingSport = 'obedience' | 'mondioring';
export type Rulebook = 'ch' | 'vdh' | 'fci';
export type Lang = 'de' | 'en' | 'fr' | 'it';
export type Names = Record<Lang, string>;

export interface SourceRef {
  name: string;
  validFrom: string;   // ISO-Datum
  url: string;
}

export interface RingExercise {
  id: string;
  name: Names;
  /** Obedience: Note × Koeffizient. */
  coefficient?: number;
  maxPoints: number;
  /** Mondioring: Gruppe im Programm. */
  group?: 'obedience' | 'jumps' | 'protection';
  /** Mondioring-Sprünge, von denen nur einer bzw. einer von zweien zählt. */
  jumpChoice?: boolean;
}

export interface Grade { key: 'excellent' | 'veryGood' | 'good' | 'sufficient'; min: number }

export interface RingClass {
  id: string;
  sport: RingSport;
  rulebooks: Rulebook[];
  label: Names;
  maxTotal: number;
  exercises: RingExercise[];
  /** Mondioring Kat. I/II: wie viele Sprünge aus jumpChoice zählen. */
  jumpsToChoose?: number;
  grades: Grade[];
  /** Aufstieg in die nächste Klasse: Mindestpunkte und Anzahl nötiger Ergebnisse. */
  promotion?: { minPoints: number; times: number; nextClassId: string };
  source: SourceRef;
}

export const SOURCES = {
  fciObedience: { name: 'FCI Obedience Rules Classes 1–3', validFrom: '2025-01-01', url: 'https://www.fci.be/medias/OBE-REG-COB-123-20250101-en-19816.pdf' },
  chObedience: { name: 'TKAMO/SKG Obedience Reglement', validFrom: '2025-01-01', url: 'https://www.tkamo.ch/de/obedience/reglemente.html' },
  vdhObedience: { name: 'VDH Prüfungsordnung Obedience', validFrom: '2025-01-01', url: 'https://www.vdh.de/fileadmin/media/hundesport/obedience/2025/VDH_Pruefungsordnung_Obedience_deutsch_1-1-2025.pdf' },
  fciMondioring: { name: 'FCI-Mondioring Reglement', validFrom: '2023-11-01', url: 'https://www.fci.be/medias/MON-REG-de-17345.pdf' },
} satisfies Record<string, SourceRef>;

/** Obedience-Noten: 0 und 5 bis 10 in halben Schritten (FCI 2025, 14.1). */
export const OBEDIENCE_GRADES = [0, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10] as const;

// Qualifikation aus 320 Punkten: Vorzüglich 80 %, Sehr gut 70 %, Gut 60 % (FCI, CH, VDH gleich).
const OB_GRADES: Grade[] = [{ key: 'excellent', min: 256 }, { key: 'veryGood', min: 224 }, { key: 'good', min: 192 }];

const n = (de: string, en: string, fr: string, it: string): Names => ({ de, en, fr, it });
const ob = (id: string, coefficient: number, name: Names): RingExercise => ({ id, name, coefficient, maxPoints: coefficient * 10 });

const GENERAL = n('Gesamteindruck', 'General impression', 'Impression générale', 'Impressione generale');
const HEEL = n('Freifolge', 'Heelwork', 'Marche au pied', 'Condotta');

const OBEDIENCE: RingClass[] = [
  {
    id: 'ob-ch-beginners', sport: 'obedience', rulebooks: ['ch'], maxTotal: 320, grades: OB_GRADES,
    label: n('Beginners', 'Beginners', 'Débutants', 'Principianti'),
    promotion: { minPoints: 256, times: 1, nextClassId: 'ob-1' }, source: SOURCES.chObedience,
    exercises: [
      ob('ob-ch-b-1', 3, n('Platz in der Gruppe (30 s)', 'Down in group (30 s)', 'Couché en groupe (30 s)', 'Terra in gruppo (30 s)')),
      ob('ob-ch-b-2', 4, HEEL),
      ob('ob-ch-b-3', 3, n('Position aus der Bewegung', 'Position during heelwork', 'Position en marche', 'Posizione in movimento')),
      ob('ob-ch-b-4', 3, n('Heranrufen', 'Recall', 'Rappel', 'Richiamo')),
      ob('ob-ch-b-5', 3, n('Sprung über die Hürde', 'Jump over hurdle', 'Saut de haie', 'Salto della siepe')),
      ob('ob-ch-b-6', 4, n('Voransenden ins Viereck', 'Send away into square', 'Envoi dans le carré', 'Invio nel quadrato')),
      ob('ob-ch-b-7', 3, n('Bringen eines Gegenstands', 'Retrieve', 'Rapport d’objet', 'Riporto')),
      ob('ob-ch-b-8', 4, n('Distanzkontrolle', 'Distance control', 'Positions à distance', 'Controllo a distanza')),
      ob('ob-ch-b-9', 3, n('Um Kegelgruppe schicken', 'Send round cones', 'Contournement de cônes', 'Giro dei coni')),
      ob('ob-ch-b-10', 2, GENERAL),
    ],
  },
  {
    id: 'ob-vdh-beginner', sport: 'obedience', rulebooks: ['vdh'], maxTotal: 320, grades: OB_GRADES,
    label: n('Beginner', 'Beginner', 'Débutants', 'Principianti'),
    promotion: { minPoints: 256, times: 1, nextClassId: 'ob-1' }, source: SOURCES.vdhObedience,
    exercises: [
      ob('ob-vdh-b-1', 4, n('Verhalten gegenüber anderen Hunden', 'Behaviour towards other dogs', 'Comportement envers les chiens', 'Comportamento verso altri cani')),
      ob('ob-vdh-b-2', 3, n('Liegen in der Gruppe (1 Min.)', 'Down in group (1 min)', 'Couché en groupe (1 min)', 'Terra in gruppo (1 min)')),
      ob('ob-vdh-b-3', 3, HEEL),
      ob('ob-vdh-b-4', 2, n('Sitz/Steh/Platz aus der Bewegung', 'Sit/stand/down during heelwork', 'Assis/debout/couché en marche', 'Seduto/in piedi/terra in movimento')),
      ob('ob-vdh-b-5', 3, n('Quadrat mit Platz', 'Square with down', 'Carré avec couché', 'Quadrato con terra')),
      ob('ob-vdh-b-6', 3, n('Abrufen aus dem Quadrat', 'Recall from square', 'Rappel du carré', 'Richiamo dal quadrato')),
      ob('ob-vdh-b-7', 3, n('Sprung über die Hürde', 'Jump over hurdle', 'Saut de haie', 'Salto della siepe')),
      ob('ob-vdh-b-8', 3, n('Apport auf ebener Erde', 'Retrieve on flat', 'Rapport au sol', 'Riporto a terra')),
      ob('ob-vdh-b-9', 3, n('Distanzkontrolle', 'Distance control', 'Positions à distance', 'Controllo a distanza')),
      ob('ob-vdh-b-10', 3, n('Um Pylonen/Tonne schicken', 'Send round cones/barrel', 'Contournement cônes/tonneau', 'Giro coni/barile')),
      ob('ob-vdh-b-11', 2, GENERAL),
    ],
  },
  {
    id: 'ob-1', sport: 'obedience', rulebooks: ['ch', 'vdh', 'fci'], maxTotal: 320, grades: OB_GRADES,
    label: n('Klasse 1', 'Class 1', 'Classe 1', 'Classe 1'),
    promotion: { minPoints: 256, times: 1, nextClassId: 'ob-2' }, source: SOURCES.fciObedience,
    exercises: [
      ob('ob-1-1', 3, n('Sitzen in der Gruppe (1 Min.)', 'Sitting in group (1 min)', 'Assis en groupe (1 min)', 'Seduto in gruppo (1 min)')),
      ob('ob-1-2', 4, HEEL),
      ob('ob-1-3', 3, n('Steh/Sitz/Platz aus der Bewegung', 'Stand/sit/down during heelwork', 'Debout/assis/couché en marche', 'In piedi/seduto/terra in movimento')),
      ob('ob-1-4', 4, n('Abrufen', 'Recall', 'Rappel', 'Richiamo')),
      ob('ob-1-5', 4, n('Voraussenden ins Quadrat, Platz', 'Send away into square, down', 'Envoi dans le carré, couché', 'Invio nel quadrato, terra')),
      ob('ob-1-6', 4, n('Distanzkontrolle', 'Distance control', 'Positions à distance', 'Controllo a distanza')),
      ob('ob-1-7', 4, n('Apportieren und Hürde', 'Retrieve over hurdle', 'Rapport avec saut de haie', 'Riporto con salto')),
      ob('ob-1-8', 4, n('Um Kegelgruppe/Tonne schicken', 'Send round cones/barrel', 'Contournement cônes/tonneau', 'Giro coni/barile')),
      ob('ob-1-9', 2, GENERAL),
    ],
  },
  {
    id: 'ob-2', sport: 'obedience', rulebooks: ['ch', 'vdh', 'fci'], maxTotal: 320, grades: OB_GRADES,
    label: n('Klasse 2', 'Class 2', 'Classe 2', 'Classe 2'),
    promotion: { minPoints: 256, times: 1, nextClassId: 'ob-3' }, source: SOURCES.fciObedience,
    exercises: [
      ob('ob-2-1', 3, n('Liegen in der Gruppe (2 Min., HF ausser Sicht)', 'Down in group (2 min, out of sight)', 'Couché en groupe (2 min, hors vue)', 'Terra in gruppo (2 min, fuori vista)')),
      ob('ob-2-2', 4, HEEL),
      ob('ob-2-3', 3, n('Positionen aus der Bewegung', 'Positions during heelwork', 'Positions en marche', 'Posizioni in movimento')),
      ob('ob-2-4', 3, n('Abrufen mit Steh', 'Recall with stand', 'Rappel avec debout', 'Richiamo con in piedi')),
      ob('ob-2-5', 4, n('Quadrat mit Richtung, Platz, Abrufen', 'Send away with directing, down, recall', 'Envoi dirigé, couché, rappel', 'Invio diretto, terra, richiamo')),
      ob('ob-2-6', 3, n('Apportieren mit Richtung', 'Directed retrieve', 'Rapport dirigé', 'Riporto diretto')),
      ob('ob-2-7', 3, n('Geruchsidentifikation', 'Scent discrimination', 'Identification d’odeur', 'Discriminazione olfattiva')),
      ob('ob-2-8', 4, n('Distanzkontrolle', 'Distance control', 'Positions à distance', 'Controllo a distanza')),
      ob('ob-2-9', 3, n('Kegelgruppe, Stopp und Sprung', 'Cones, stop and jump', 'Cônes, arrêt et saut', 'Coni, stop e salto')),
      ob('ob-2-10', 2, GENERAL),
    ],
  },
  {
    id: 'ob-3', sport: 'obedience', rulebooks: ['ch', 'vdh', 'fci'], maxTotal: 320, grades: OB_GRADES, source: SOURCES.fciObedience,
    label: n('Klasse 3', 'Class 3', 'Classe 3', 'Classe 3'),
    exercises: [
      ob('ob-3-1', 2, n('Sitzen in der Gruppe (2 Min., HF ausser Sicht)', 'Sitting in group (2 min, out of sight)', 'Assis en groupe (2 min, hors vue)', 'Seduto in gruppo (2 min, fuori vista)')),
      ob('ob-3-2', 2, n('Liegen in der Gruppe mit Abrufen', 'Down in group with recall', 'Couché en groupe avec rappel', 'Terra in gruppo con richiamo')),
      ob('ob-3-3', 4, HEEL),
      ob('ob-3-4', 3, n('Steh, Sitz und Platz aus der Bewegung', 'Stand, sit and down during heelwork', 'Debout, assis et couché en marche', 'In piedi, seduto e terra in movimento')),
      ob('ob-3-5', 3, n('Abrufen mit Positionen', 'Recall with positions', 'Rappel avec positions', 'Richiamo con posizioni')),
      ob('ob-3-6', 4, n('Quadrat mit Richtung, Platz, Abrufen', 'Send away with directing, down, recall', 'Envoi dirigé, couché, rappel', 'Invio diretto, terra, richiamo')),
      ob('ob-3-7', 3, n('Apportieren auf Anweisung', 'Directed retrieve', 'Rapport dirigé', 'Riporto diretto')),
      ob('ob-3-8', 4, n('Kegelgruppe, Position, Apport und Sprung', 'Cones, position, retrieve and jump', 'Cônes, position, rapport et saut', 'Coni, posizione, riporto e salto')),
      ob('ob-3-9', 3, n('Geruchsidentifikation', 'Scent discrimination', 'Identification d’odeur', 'Discriminazione olfattiva')),
      ob('ob-3-10', 4, n('Distanzkontrolle', 'Distance control', 'Positions à distance', 'Controllo a distanza')),
    ],
  },
];

// ── Mondioring (FCI, gültig ab 1.11.2023) ───────────────────────────────────
const mr = (id: string, group: RingExercise['group'], maxPoints: number, name: Names, jumpChoice = false): RingExercise =>
  ({ id, name, group, maxPoints, ...(jumpChoice ? { jumpChoice } : {}) });

const MR_N = {
  heel: HEEL,
  absence: n('Abwesenheit des Hundeführers', 'Absence of the handler', 'Absence du maître', 'Assenza del conduttore'),
  food: n('Futterverweigerung', 'Refusal of food', 'Refus d’appât', 'Rifiuto del cibo'),
  sendAway: n('Voraussenden', 'Send away', 'Envoi en avant', 'Invio in avanti'),
  retrieve: n('Apportieren', 'Retrieve of thrown object', 'Rapport d’objet lancé', 'Riporto oggetto lanciato'),
  positions: n('Positionen', 'Positions', 'Positions', 'Posizioni'),
  search: n('Gegenstand suchen', 'Search for object', 'Recherche d’objet', 'Ricerca oggetto'),
  palisade: n('Steilwand', 'Palisade', 'Palissade', 'Palizzata'),
  hurdle: n('Hürde', 'Hurdle', 'Haie', 'Siepe'),
  long: n('Weitsprung', 'Long jump', 'Saut en longueur', 'Salto in lungo'),
  stick: n('Angriff von vorne mit Stock', 'Face attack with baton', 'Attaque de face au bâton', 'Attacco frontale con bastone'),
  flee: n('Gebissene Flucht', 'Flee attack', 'Attaque fuyante', 'Attacco in fuga'),
  defence: n('Führerverteidigung', 'Defence of handler', 'Défense du maître', 'Difesa del conduttore'),
  stopped: n('Abgebrochene Flucht', 'Stopped flee attack', 'Attaque arrêtée', 'Attacco interrotto'),
  escort: n('Revieren und Transport', 'Search and escort', 'Recherche et conduite', 'Ricerca e scorta'),
  accessories: n('Angriff von vorne mit Gegenständen', 'Face attack with accessories', 'Attaque de face avec accessoires', 'Attacco frontale con accessori'),
  guard: n('Gegenstandsbewachen', 'Guard an object', 'Garde d’objet', 'Guardia dell’oggetto'),
};

const MR_GRADES_400: Grade[] = [{ key: 'excellent', min: 360 }, { key: 'veryGood', min: 340 }, { key: 'good', min: 320 }, { key: 'sufficient', min: 300 }];

const MONDIORING: RingClass[] = [
  {
    id: 'mr-1', sport: 'mondioring', rulebooks: ['fci'], maxTotal: 200, jumpsToChoose: 1, grades: [], source: SOURCES.fciMondioring,
    label: n('Kategorie I', 'Level I', 'Catégorie I', 'Categoria I'),
    promotion: { minPoints: 160, times: 2, nextClassId: 'mr-2' },
    exercises: [
      mr('mr-1-heel', 'obedience', 6, MR_N.heel), mr('mr-1-absence', 'obedience', 10, MR_N.absence),
      mr('mr-1-food', 'obedience', 5, MR_N.food), mr('mr-1-send', 'obedience', 12, MR_N.sendAway),
      mr('mr-1-retrieve', 'obedience', 12, MR_N.retrieve), mr('mr-1-positions', 'obedience', 10, MR_N.positions),
      mr('mr-1-palisade', 'jumps', 15, MR_N.palisade, true), mr('mr-1-hurdle', 'jumps', 15, MR_N.hurdle, true),
      mr('mr-1-long', 'jumps', 15, MR_N.long, true),
      mr('mr-1-stick', 'protection', 50, MR_N.stick), mr('mr-1-flee', 'protection', 50, MR_N.flee),
      mr('mr-1-defence', 'protection', 30, MR_N.defence),
    ],
  },
  {
    id: 'mr-2', sport: 'mondioring', rulebooks: ['fci'], maxTotal: 300, jumpsToChoose: 1, grades: [], source: SOURCES.fciMondioring,
    label: n('Kategorie II', 'Level II', 'Catégorie II', 'Categoria II'),
    promotion: { minPoints: 240, times: 2, nextClassId: 'mr-3' },
    exercises: [
      mr('mr-2-heel', 'obedience', 6, MR_N.heel), mr('mr-2-absence', 'obedience', 10, MR_N.absence),
      mr('mr-2-food', 'obedience', 10, MR_N.food), mr('mr-2-send', 'obedience', 12, MR_N.sendAway),
      mr('mr-2-retrieve', 'obedience', 12, MR_N.retrieve), mr('mr-2-positions', 'obedience', 20, MR_N.positions),
      mr('mr-2-search', 'obedience', 15, MR_N.search),
      mr('mr-2-hurdle', 'jumps', 20, MR_N.hurdle),
      mr('mr-2-palisade', 'jumps', 15, MR_N.palisade, true), mr('mr-2-long', 'jumps', 15, MR_N.long, true),
      mr('mr-2-stick', 'protection', 40, MR_N.stick), mr('mr-2-flee', 'protection', 30, MR_N.flee),
      mr('mr-2-defence', 'protection', 30, MR_N.defence), mr('mr-2-escort', 'protection', 40, MR_N.escort),
      mr('mr-2-accessories', 'protection', 40, MR_N.accessories),
    ],
  },
  {
    id: 'mr-3', sport: 'mondioring', rulebooks: ['fci'], maxTotal: 400, grades: MR_GRADES_400, source: SOURCES.fciMondioring,
    label: n('Kategorie III', 'Level III', 'Catégorie III', 'Categoria III'),
    exercises: [
      mr('mr-3-heel', 'obedience', 6, MR_N.heel), mr('mr-3-absence', 'obedience', 10, MR_N.absence),
      mr('mr-3-food', 'obedience', 10, MR_N.food), mr('mr-3-send', 'obedience', 12, MR_N.sendAway),
      mr('mr-3-retrieve', 'obedience', 12, MR_N.retrieve), mr('mr-3-positions', 'obedience', 20, MR_N.positions),
      mr('mr-3-search', 'obedience', 15, MR_N.search),
      mr('mr-3-palisade', 'jumps', 15, MR_N.palisade), mr('mr-3-hurdle', 'jumps', 20, MR_N.hurdle),
      mr('mr-3-long', 'jumps', 20, MR_N.long),
      mr('mr-3-stick', 'protection', 50, MR_N.stick), mr('mr-3-flee', 'protection', 30, MR_N.flee),
      mr('mr-3-stopped', 'protection', 30, MR_N.stopped), mr('mr-3-defence', 'protection', 30, MR_N.defence),
      mr('mr-3-escort', 'protection', 40, MR_N.escort), mr('mr-3-accessories', 'protection', 50, MR_N.accessories),
      mr('mr-3-guard', 'protection', 30, MR_N.guard),
    ],
  },
];

export const RING_CLASSES: readonly RingClass[] = [...OBEDIENCE, ...MONDIORING];

export function classById(id: string | null | undefined): RingClass | null {
  return RING_CLASSES.find(c => c.id === id) ?? null;
}

/** Klassen einer Sparte in Prüfungsreihenfolge; Obedience je nach Regelwerk (Beginners CH oder VDH). */
export function classesFor(sport: RingSport, rulebook: Rulebook = 'ch'): RingClass[] {
  if (sport === 'mondioring') return MONDIORING;
  return OBEDIENCE.filter(c => c.rulebooks.includes(rulebook));
}

export function exerciseById(cls: RingClass, id: string): RingExercise | null {
  return cls.exercises.find(e => e.id === id) ?? null;
}

export function nameOf(names: Names, locale: string | null | undefined): string {
  const l = (locale ?? 'de').slice(0, 2) as Lang;
  return names[l] ?? names.de;
}
