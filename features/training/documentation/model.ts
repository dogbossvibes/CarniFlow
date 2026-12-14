import type { TrainingExercise, TrainingUnit } from '@/types/trainingUnit';
import { LEARNING_SCALE, levelOf, LEVEL_VALUE, type RatingScale } from './learningLevel';
import { assessmentField, type Assessment } from './assessment';

export type PlannedExercise = {
  key: string;
  discipline: string;
  name: string;
  rating: number | null;
  // 'lernstufe' nur, wenn rating ausdrücklich als Lernstufe gesetzt wurde.
  ratingScale?: RatingScale | null;
  // Ursprüngliche alte Sternebewertung beim Bearbeiten – wird wiederhergestellt,
  // wenn eine neu gesetzte Lernstufe wieder entfernt wird (kein Datenverlust).
  legacyRating?: number | null;
  notes: string | null;
  // Einschätzung des heutigen Trainings (getrennt vom Ausbildungsstand).
  assessment?: Assessment | null;
  // Der Server hat das Feld für diese Übung schon geliefert (Spalte vorhanden).
  assessmentKnown?: boolean;
  performed: boolean;
  durationSec?: number | null;
  nextFocus?: string;
  nextFocusId?: string;
  sourceUnitId?: string;
  sourceExerciseId?: string;
  exerciseKey?: string;
  disciplineKey?: string | null;
  identityNew?: boolean;
};

export function localDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function measuredMinutes(seconds?: string): number | null {
  if (!seconds?.trim()) return null;
  const n = Number(seconds);
  return Number.isFinite(n) && n > 0 ? Math.max(1, Math.round(n / 60)) : null;
}

export function relevantUnits(units: readonly TrainingUnit[], ownerId: string, dogId: string, discipline: string): TrainingUnit[] {
  return units.filter(u => u.owner_id === ownerId && u.dog_id === dogId && u.status === 'completed'
    && u.exercises?.some(e => e.discipline === discipline))
    .sort((a, b) => b.session_date.localeCompare(a.session_date) || b.created_at.localeCompare(a.created_at));
}

// Explicit reuse of a selected historical row. Never infer identity from its
// display name, and never copy notes, media or trainer permission.
// Trainingsdoku neu (T-184): vorgewählte Übungen gelten als heute trainiert;
// nur eine ausdrücklich als Lernstufe gespeicherte Bewertung wird vorbelegt –
// alte Sterne nie.
export function planFromHistory(unit: TrainingUnit, exercise: TrainingExercise, key: string): PlannedExercise {
  const level = levelOf(exercise);
  return {
    key, discipline: exercise.discipline, name: exercise.exercise_name,
    rating: level ? LEVEL_VALUE[level] : null, ratingScale: level ? LEARNING_SCALE : null,
    notes: null, performed: true,
    sourceUnitId: unit.id, sourceExerciseId: exercise.id,
    exerciseKey: exercise.exercise_identity_id ?? undefined,
    disciplineKey: exercise.discipline_key,
  };
}

export function lastExerciseHistory(units: readonly TrainingUnit[], exercise: PlannedExercise): { unit: TrainingUnit; exercise: TrainingExercise }[] {
  const result: { unit: TrainingUnit; exercise: TrainingExercise }[] = [];
  for (const unit of units) {
    const matches = unit.exercises?.filter(e => e.discipline === exercise.discipline && (
      (exercise.exerciseKey && e.exercise_identity_id === exercise.exerciseKey)
        || (unit.id === exercise.sourceUnitId && !!exercise.sourceExerciseId && e.id === exercise.sourceExerciseId)
    )) ?? [];
    // Ambiguous legacy records are not assigned by name or array position.
    if (matches.length === 1) result.push({ unit, exercise: matches[0] });
  }
  return result;
}

export function performedExercises(selected: readonly PlannedExercise[]) {
  return selected.filter(e => e.performed).map((e, i) => ({
    discipline: e.discipline, exercise_name: e.name, rating: e.rating,
    // Immer ausdrücklich senden: 'lernstufe' nur bei gesetzter Lernstufe, sonst null.
    // Fehlt das Feld, behält der Server beim Bearbeiten die alte Markierung –
    // Zurücksetzen auf Sterne bzw. Löschen einer Stufe muss sie aber entfernen.
    // Setzt die rating_scale-Migration voraus (td_request kennt das Feld erst danach).
    rating_scale: e.ratingScale === LEARNING_SCALE && e.rating != null ? LEARNING_SCALE : null,
    ...assessmentField(e.assessment, e.assessmentKnown),
    notes: e.notes?.trim() || null, duration_sec: e.durationSec ?? null, seq_index: i,
  }));
}
