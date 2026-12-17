import type { FeedItem } from '@/services/trainingFeed';
import { localDayKey } from '@/features/dogs/dateInput';
import type { WalkSummary } from './repository';
import type { RouteTuple } from './model';

// Spaziergänge im Trainingsjournal (17.12.). Rein, nur Anzeige: macht aus der
// Gassi-Liste (lokal + Konto) Einträge in derselben Form wie die Trainings, damit
// Filter, Gruppen und Seiten des Journals unverändert funktionieren.
// Zählen: Nur Spaziergänge mit «Als Training zählen» gehen in die Trainingszahlen ein.

export const WALK_FILTER = '__walks__';

export interface WalkFeedItem extends FeedItem {
  sessionType: 'gassi';
  walk: { dogIds: string[]; training: boolean; preview?: RouteTuple[][]; manual?: boolean };
}

export const isWalkItem = (it: FeedItem): it is WalkFeedItem => it.sessionType === 'gassi';
/** Zählt als Training (alles ausser Spaziergängen ohne «Als Training zählen»). */
export const countsAsTraining = (it: FeedItem): boolean => !isWalkItem(it) || !!it.walk?.training;

/** Spaziergang → Journal-Eintrag. `walkLabel` steht als «Sparte», solange er kein Training ist. */
export function walkToFeedItem(w: WalkSummary, walkLabel: string, dogNames: Readonly<Record<string, string>>): WalkFeedItem | null {
  const day = localDayKey(w.startedAt);
  if (!day || !w.startedAt) return null;
  const durationSec = w.durationS > 0 ? Math.round(w.durationS) : null;
  const discipline = w.training?.discipline ?? walkLabel;
  const names = w.dogIds.map(id => dogNames[id]).filter(Boolean);
  return {
    id: w.id, owner_id: '', dog_id: w.dogIds[0] ?? null, session_date: day,
    started_at: w.startedAt, ended_at: null, duration_sec: durationSec, rating: null, score: null,
    notes: w.training?.note ?? null, photos: [], videos: [], audio_files: [],
    motivation: null, konzentration: null, praezision: null, ausdauer: null, trieblage: null, impulskontrolle: null,
    shared_with_trainer: false, status: 'completed', created_at: w.startedAt,
    dog: names.length ? { name: names.join(', ') } : null,
    exercises: [{ discipline, exercise_name: w.training?.note ?? discipline, rating: null, notes: w.training?.note ?? null, duration_sec: durationSec, seq_index: 0 }],
    source: 'session', sessionType: 'gassi', distance_meters: w.distanceM,
    walk: { dogIds: [...w.dogIds], training: !!w.training, ...(w.preview ? { preview: w.preview } : {}), ...(w.manual ? { manual: true } : {}) },
  } as WalkFeedItem;
}

/**
 * Trainings-Zeitleiste + Spaziergänge. Spaziergänge kommen nur aus der Gassi-Liste
 * (sie kennt auch noch nicht hochgeladene); als Training gezählte Spaziergänge aus der
 * Trainings-Zeitleiste werden dadurch nicht doppelt gezeigt. Neueste zuerst.
 */
export function mergeJournal(feed: readonly FeedItem[], walks: readonly WalkFeedItem[]): FeedItem[] {
  const walkIds = new Set(walks.map(w => w.id));
  const out = feed.filter(it => !(isWalkItem(it) && walkIds.has(it.id)));
  // Die Zeitleiste ist schon sortiert und bleibt in ihrer Reihenfolge; jeder Spaziergang
  // kommt vor den ersten älteren Eintrag (Tag, dann Zeitpunkt).
  const older = (it: FeedItem, w: FeedItem) => it.session_date < w.session_date
    || (it.session_date === w.session_date && (it.created_at ?? '') < (w.created_at ?? ''));
  const sorted = [...walks].sort((a, b) => (older(a, b) ? 1 : older(b, a) ? -1 : 0));
  for (const w of sorted) {
    const at = out.findIndex(it => older(it, w));
    if (at < 0) out.push(w); else out.splice(at, 0, w);
  }
  return out;
}

/** Hundefilter: Ein Spaziergang mit mehreren Hunden gehört zu jedem davon. */
export function forDogFilter(items: readonly FeedItem[], dogId: string | null): FeedItem[] {
  if (!dogId) return [...items];
  return items.map(it => (isWalkItem(it) && it.walk.dogIds.includes(dogId) && it.dog_id !== dogId ? { ...it, dog_id: dogId } : it));
}
