import type { TrainingExercise } from '@/types/trainingUnit';

// Einschätzung des heutigen Trainings pro Übung (Trainingsdoku 14.12.2026).
//
// Bewusst NICHT dasselbe wie der Ausbildungsstand (Neu/Lernen/Festigen/Sitzt in
// rating + rating_scale): Die Einschätzung sagt nur, wie es heute lief. Daraus wird
// nichts abgeleitet – kein Trend, kein «besser als letztes Mal», keine Empfehlung.
// Gespeichert in training_exercises.assessment (Migration 20261229120000).

export const ASSESSMENTS = ['sehr_gut', 'gut', 'durchzogen', 'schwierig'] as const;
export type Assessment = (typeof ASSESSMENTS)[number];

export function isAssessment(value: unknown): value is Assessment {
  return typeof value === 'string' && (ASSESSMENTS as readonly string[]).includes(value);
}

/** Gespeicherte Einschätzung lesen; Unbekanntes oder Fehlendes = keine. */
export function assessmentOf(exercise: Pick<TrainingExercise, 'assessment'> | null | undefined): Assessment | null {
  return isAssessment(exercise?.assessment) ? exercise!.assessment as Assessment : null;
}

/**
 * Hat der Server das Feld geliefert? Dann kennt er die Spalte (Migration angewendet)
 * und eine gelöschte Einschätzung darf ausdrücklich als null gesendet werden.
 */
export function serverKnowsAssessment(exercise: object | null | undefined): boolean {
  return !!exercise && Object.prototype.hasOwnProperty.call(exercise, 'assessment');
}

/**
 * Feld fürs Speichern. Ohne Wert und ohne Hinweis, dass der Server die Spalte kennt,
 * wird das Feld weggelassen: So speichert die App auch dann normal, wenn die
 * Migration noch fehlt (der Server lehnt unbekannte Felder ab), und ältere
 * gespeicherte Werte bleiben beim Bearbeiten unangetastet.
 */
export function assessmentField(value: Assessment | null | undefined, known: boolean | undefined): { assessment?: Assessment | null } {
  if (isAssessment(value)) return { assessment: value };
  return known ? { assessment: null } : {};
}
