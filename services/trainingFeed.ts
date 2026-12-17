import type { TrainingUnit, TrainingExercise } from '@/types/trainingUnit';
import type { TrainingSession } from '@/types';
import { isSpartePageSessionType } from '@/features/sparte-page/sessionTypes';
// Spaziergänge (Gassi-Modus) sind kein Training: nicht im Trainingsverlauf.
// Ausnahme (17.12.): «Als Training zählen» eingeschaltet → als Training der gewählten Sparte.
import { isGassiSessionType, parseGassiData } from '@/features/gassi/model';

// Nicht-destruktive Lese-Vereinheitlichung: altes (training_sessions), neues
// (training_units) und GPS-Fährten (track_sessions) werden zu EINER
// normalisierten Zeitleiste gemischt. Fremd-Einträge werden in die
// TrainingUnit-Form überführt (1 Eintrag = 1 Übung).

export type FeedSource = 'unit' | 'session' | 'track';
export interface FeedItem extends TrainingUnit {
  source: FeedSource;
  /** Nur GPS-Fährten: Länge der gelegten Fährte in Metern (sonst undefined). */
  distance_meters?: number | null;
  /** Nur GPS-Fährten: Startkoordinate der Fährte, falls gespeichert (nur lesen). */
  place?: { lat: number; lng: number } | null;
  /** Nur GPS-Fährten: frei eingegebener Ortsname, falls vorhanden. */
  location_name?: string | null;
  /** Nur GPS-Fährten: liegt nur auf diesem Gerät, Upload ausstehend oder fehlgeschlagen. */
  localOnly?: boolean;
  /** Nur Alt-Sitzungen (training_sessions): Sitzungstyp, z. B. 'zughund' für einen Zughund-Lauf. */
  sessionType?: string | null;
  /** Nur Spaziergänge (sessionType 'gassi'): alle Hunde des Spaziergangs; training = zählt als Training. */
  walk?: { dogIds: string[]; training: boolean };
}

export function sessionToFeedItem(s: TrainingSession): FeedItem {
  const durationSec = s.duration_minutes != null ? s.duration_minutes * 60 : null;
  const exercise: TrainingExercise = {
    discipline:    s.category,
    exercise_name: s.title?.trim() || s.category,
    rating:        s.rating,
    notes:         s.notes,
    duration_sec:  durationSec,
    seq_index:     0,
  };
  return {
    id:           s.id,
    owner_id:     s.owner_id,
    dog_id:       s.dog_id,
    session_date: s.session_date,
    started_at:   null,
    ended_at:     null,
    duration_sec: durationSec,
    rating:       s.rating,
    score:        null,
    notes:        s.notes,
    photos:       [],
    videos:       [],
    audio_files:  [],
    motivation:      s.motivation,
    konzentration:   s.konzentration,
    praezision:      s.praezision,
    ausdauer:        s.ausdauer,
    trieblage:       s.trieblage,
    impulskontrolle: s.impulskontrolle,
    shared_with_trainer: false,
    status:       'completed',
    created_at:   s.created_at,
    dog:          s.dog,
    exercises:    [exercise],
    source:       'session',
    // Zughund-Lauf: Typ und Strecke mitgeben (Verlauf öffnet die eigene Auswertung,
    // Abzeichen zählen die Kilometer). Andere Sitzungen bleiben wie bisher.
    ...(sessionType(s) === 'zughund' ? { sessionType: 'zughund', distance_meters: sessionDistance(s) } : {}),
  };
}

function sessionType(s: TrainingSession): string | null {
  const v = (s as { type?: unknown }).type;
  return typeof v === 'string' ? v : null;
}
function sessionDistance(s: TrainingSession): number | null {
  const v = (s as { distance_meters?: unknown }).distance_meters;
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
}

/** Spaziergang mit «Als Training zählen» → Training der gewählten Sparte. Sonst null (bleibt draussen). */
export function gassiTrainingToFeedItem(s: TrainingSession): FeedItem | null {
  const track = (s as { track_data?: unknown }).track_data;
  const data = parseGassiData(track && typeof track === 'object' ? (track as { gassi?: unknown }).gassi : null);
  if (!data?.training) return null;
  const base = sessionToFeedItem(s);
  const durationSec = data.durationS > 0 ? Math.round(data.durationS) : base.duration_sec;
  return {
    ...base,
    duration_sec: durationSec,
    notes: data.training.note,
    exercises: [{ discipline: data.training.discipline, exercise_name: data.training.note ?? data.training.discipline, rating: null, notes: data.training.note, duration_sec: durationSec, seq_index: 0 }],
    sessionType: 'gassi',
    distance_meters: data.distanceM,
    walk: { dogIds: data.dogIds.length ? data.dogIds : base.dog_id ? [base.dog_id] : [], training: true },
  };
}

export function unitToFeedItem(u: TrainingUnit): FeedItem {
  return { ...u, source: 'unit' };
}

// Aktive Fährten leben in training_sessions(type='track') — Zeile dorthin mappen.
export function trackRowToFeedItem(t: any): FeedItem {
  const dauer = t.search_duration_seconds ?? t.duration_seconds ?? null;
  const exercise: TrainingExercise = {
    discipline:    'Fährte',
    exercise_name: t.surface_types?.[0] ? `Fährte · ${t.surface_types[0]}` : 'GPS-Fährte',
    rating:        t.rating ?? null,
    notes:         t.notes ?? null,
    duration_sec:  dauer,
    seq_index:     0,
  };
  return {
    id:           t.id,
    owner_id:     t.owner_id,
    dog_id:       t.dog_id,
    session_date: t.session_date,
    started_at:   t.started_at ?? null,
    ended_at:     t.ended_at ?? null,
    duration_sec: dauer,
    rating:       t.rating ?? null,
    score:        null,
    notes:        t.notes ?? null,
    photos:       [],
    videos:       [],
    audio_files:  [],
    motivation:      null,
    konzentration:   null,
    praezision:      null,
    ausdauer:        null,
    trieblage:       null,
    impulskontrolle: null,
    shared_with_trainer: false,
    status:       'completed',
    created_at:   t.created_at,
    dog:          t.dog,
    exercises:    [exercise],
    source:       'track',
    distance_meters: t.distance_meters ?? null,
    place: typeof t.latitude === 'number' && typeof t.longitude === 'number' ? { lat: t.latitude, lng: t.longitude } : null,
    location_name: typeof t.location_name === 'string' ? t.location_name : null,
    ...(t.localOnly === true ? { localOnly: true } : {}),
  };
}

export function buildFeed(
  units: TrainingUnit[],
  sessions: TrainingSession[],
  tracks: any[] = [],
): FeedItem[] {
  const items = [
    ...units.map(unitToFeedItem),
    // GPS-Fährten liegen als training_sessions(type='track') UND als tracks vor.
    // type='track' aus den Sessions herausfiltern, damit jede Fährte genau einmal
    // (als track, Sparte „Fährte") im vereinheitlichten Feed erscheint.
    // Agility-Läufe (type='agility') und Obedience-/Mondioring-Bewertungen ebenfalls nicht: Sie gehören zum Training, das beim
    // Abschliessen in der normalen Trainingsdoku entsteht (dort stehen Dauer und Läufe).
    // Die Läufe selbst zeigt die Agility-Seite; so erscheint ein Training nicht doppelt.
    ...sessions.filter((s) => { const type = (s as { type?: string }).type; return type !== 'track' && !isSpartePageSessionType(type) && !isGassiSessionType(type); }).map(sessionToFeedItem),
    // Spaziergänge nur, wenn «Als Training zählen» eingeschaltet ist.
    ...sessions.filter((s) => isGassiSessionType((s as { type?: string }).type)).map(gassiTrainingToFeedItem).filter((it): it is FeedItem => !!it),
    ...tracks.map(trackRowToFeedItem),
  ];
  return items.sort((a, b) => {
    if (a.session_date !== b.session_date) return a.session_date < b.session_date ? 1 : -1;
    return a.created_at < b.created_at ? 1 : -1;
  });
}
