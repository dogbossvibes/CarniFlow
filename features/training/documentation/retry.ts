import type { TrainingExercise, TrainingUnit } from '@/types/trainingUnit';

const equal = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => equal(v, b[i]));
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const left = Object.keys(a).sort(); const right = Object.keys(b).sort();
    return equal(left, right) && left.every(k => equal((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
  }
  return false;
};
/**
 * Später ergänzte, freiwillige Spalten an Übungen. Sind sie leer, zählen sie im Fingerabdruck
 * nicht mit: Sonst sähe jede Einheit nach dem Ergänzen der Spalte «verändert» aus, und ein
 * vorher begonnener Bearbeiten-Entwurf liesse sich nie mehr speichern. Ein gesetzter Wert
 * zählt weiterhin (das ist eine echte Änderung).
 */
const OPTIONAL_EXERCISE_COLUMNS = ['assessment'] as const;
const withoutEmptyOptional = (exercise: TrainingExercise): TrainingExercise => {
  const row = { ...exercise } as Record<string, unknown>;
  for (const key of OPTIONAL_EXERCISE_COLUMNS) if (row[key] == null) delete row[key];
  return row as unknown as TrainingExercise;
};

function fingerprintOf(unit: TrainingUnit, stripEmptyOptional: boolean): string {
  const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => [key, canonical(item)]));
    return value;
  };
  const { dog: _dog, exercises, ...row } = unit;
  return JSON.stringify(canonical({ row, exercises: (exercises ?? []).map(e => (stripEmptyOptional ? withoutEmptyOptional(e) : e))
    .sort((a, b) => (a.id ?? String(a.seq_index)).localeCompare(b.id ?? String(b.seq_index))) }));
}

export function trainingUnitFingerprint(unit: TrainingUnit): string {
  return fingerprintOf(unit, true);
}

/**
 * Passt ein gespeicherter Fingerabdruck zum aktuellen Server-Stand?
 *
 * Zwei Schreibweisen gelten: die heutige (leere optionale Spalten weggelassen) und die
 * frühere, bei der jedes gelieferte Feld mitzählt. Ein Entwurf, den eine ältere App-Version
 * nach der Migration angelegt hat, enthält z. B. `"assessment":null` und muss trotzdem
 * speicherbar bleiben. Echte Änderungen ändern beide Schreibweisen.
 */
export function trainingUnitFingerprintMatches(unit: TrainingUnit, stored: string | undefined | null): boolean {
  if (!stored) return false;
  return stored === fingerprintOf(unit, true) || stored === fingerprintOf(unit, false);
}
// Conservative reconciliation for a lost create acknowledgement. A partial or
// changed record is never overwritten/reinserted as a supposed retry repair.
// This is not an atomic server transaction or a cross-device lock.
export function isConfirmedDocumentedRetry(existing: TrainingUnit, ownerId: string,
  unit: object, exercises: readonly Omit<TrainingExercise, 'id' | 'unit_id' | 'created_at'>[]): boolean {
  if (existing.owner_id !== ownerId || existing.status !== 'completed') return false;
  if (Object.entries(unit).some(([k, v]) => !equal((existing as unknown as Record<string, unknown>)[k] ?? null, v ?? null))) return false;
  const fields = (e: Omit<TrainingExercise, 'id' | 'unit_id' | 'created_at'>) => ({
    discipline: e.discipline, exercise_name: e.exercise_name, rating: e.rating ?? null,
    rating_scale: e.rating_scale ?? null,
    assessment: e.assessment ?? null,
    notes: e.notes ?? null, duration_sec: e.duration_sec ?? null, seq_index: e.seq_index,
  });
  const sorted = (rows: readonly Omit<TrainingExercise, 'id' | 'unit_id' | 'created_at'>[]) =>
    [...rows].sort((a, b) => a.seq_index - b.seq_index).map(fields);
  return equal(sorted(existing.exercises ?? []), sorted(exercises));
}
