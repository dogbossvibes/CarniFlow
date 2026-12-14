import type { FeedItem } from '@/services/trainingFeed';
import type { ServerFocus } from '@/services/trainingDocumentService';
import { DISCIPLINES } from '@/constants/disciplines';
import { sumInWeek, trainingItemsFromFeed } from '@/features/gassi/activity';
import { isGeneralExercise } from '@/features/training/documentation/generalExercise';
import { assessmentOf, type Assessment } from '@/features/training/documentation/assessment';

// Trainings-Cockpit (Trainingsdoku 14.12.2026): reine Ableitungen aus bereits
// gespeicherten Daten. Nichts wird erfunden: kein Fokus ohne gespeicherte Notiz,
// kein Wochenziel ohne gespeichertes Ziel, keine Empfehlung.

/** «Mein nächster Fokus»: neueste offene Notiz «Für das nächste Mal» dieses Hundes. */
export function nextFocusFor(rows: readonly ServerFocus[], ownerId: string, dogId: string): { focus: ServerFocus | null; more: number } {
  const open = rows
    .filter(r => r.owner_id === ownerId && r.dog_id === dogId && (r.status === 'open' || r.status === 'practice') && r.text.trim())
    .sort((a, b) => b.source_date_snapshot.localeCompare(a.source_date_snapshot) || b.revision - a.revision || b.id.localeCompare(a.id));
  return { focus: open[0] ?? null, more: Math.max(0, open.length - 1) };
}

/**
 * Sparte einer Notiz. Der Schlüssel ist 'system:<key>' oder 'custom:<id>'. Eigene
 * Sparten über die geladenen Kategorien, sonst über die gespeicherten Übungen
 * (dort steht neben dem Schlüssel auch der Name). Unbekannt → null.
 */
export function disciplineLabelForKey(key: string, customLabels: Readonly<Record<string, string>>, feed: readonly FeedItem[]): string | null {
  if (key.startsWith('system:')) {
    const label = DISCIPLINES.find(d => d.key === key.slice(7))?.label;
    if (label) return label;
  }
  if (customLabels[key]) return customLabels[key];
  for (const item of feed) for (const e of item.exercises ?? []) if (e.discipline_key === key && e.discipline) return e.discipline;
  return null;
}

export type WeekState = 'goal' | 'none' | 'off';
export interface TrainingWeek { done: number; target: number | null; ratio: number; state: WeekState }

/**
 * Trainingsring der Woche (Mo–So). Gezählt wird jede erfasste Einheit des Hundes, wie im
 * Aktivitätsring des Gassi-Modus (ohne Zughund-Läufe, die haben ihren eigenen Ring, und ohne
 * Spaziergänge). Ein Ziel gibt es nur, wenn eines gespeichert ist (n > 0). Der automatische
 * Startwert des Gassi-Rings wird hier bewusst NICHT verwendet.
 */
export function trainingWeek(feed: readonly FeedItem[], dogId: string, storedTarget: number | null | undefined, nowMs: number): TrainingWeek {
  const done = sumInWeek(trainingItemsFromFeed(feed), dogId, nowMs);
  if (storedTarget === 0) return { done, target: null, ratio: 0, state: 'off' };
  if (typeof storedTarget === 'number' && storedTarget > 0) {
    return { done, target: storedTarget, ratio: Math.min(1, done / storedTarget), state: 'goal' };
  }
  return { done, target: null, ratio: 0, state: 'none' };
}

export interface HistoryRow {
  item: FeedItem;
  disciplines: string[];
  exercises: string[];
  moreExercises: number;
  preview: string | null;
  assessment: Assessment | null;
}

/** Chronologischer Verlauf eines Hundes, neueste Einheit zuerst (Reihenfolge wie im Journal). */
export function dogHistory(feed: readonly FeedItem[], dogId: string, limit = 5): { rows: HistoryRow[]; total: number } {
  const own = feed.filter(it => it.dog_id === dogId);
  const rows = own.slice(0, limit).map((item): HistoryRow => {
    const exercises = item.exercises ?? [];
    const disciplines = [...new Set(exercises.map(e => e.discipline?.trim()).filter((d): d is string => !!d))];
    // «Allgemeines Training» ist keine eigene Übung: nicht als Übungsname zeigen.
    const names = [...new Set(exercises.filter(e => !isGeneralExercise(e.exercise_name) && e.exercise_name?.trim()
      && !(item.source !== 'unit' && e.exercise_name === e.discipline)).map(e => e.exercise_name.trim()))];
    const preview = item.notes?.trim() || exercises.map(e => e.notes?.trim()).find(Boolean) || null;
    // Nur wenn genau eine Einschätzung vorliegt, kurz zeigen; mehrere stehen in der Einheit.
    const assessed = exercises.map(assessmentOf).filter((a): a is Assessment => !!a);
    return {
      item, disciplines: disciplines.length ? disciplines : ['Training'],
      exercises: names.slice(0, 3), moreExercises: Math.max(0, names.length - 3), preview,
      assessment: assessed.length === 1 ? assessed[0] : null,
    };
  });
  return { rows, total: own.length };
}

/** «Heute», «Gestern» oder das Datum (lokale Tagesgrenzen). */
export function dayKind(isoDay: string, now: Date): 'today' | 'yesterday' | 'date' {
  const [y, m, d] = isoDay.slice(0, 10).split('-').map(Number);
  const day = new Date(y, (m || 1) - 1, d || 1).getTime();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const diff = Math.round((today - day) / 86_400_000);
  return diff === 0 ? 'today' : diff === 1 ? 'yesterday' : 'date';
}
