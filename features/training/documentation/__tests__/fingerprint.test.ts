import { trainingUnitFingerprint } from '../retry';
import type { TrainingUnit } from '@/types/trainingUnit';

// Regression Review Charge 66: Nach dem Ergänzen der Spalte training_exercises.assessment
// liefert der Server jede Übung zusätzlich mit assessment: null. Ein vorher begonnener
// Bearbeiten-Entwurf (Fingerabdruck ohne das Feld) darf dadurch nicht als «verändert» gelten.
const exercise = (over: Record<string, unknown> = {}) => ({
  id: 'e1', unit_id: 'u1', discipline: 'UO', exercise_name: 'Fuss', rating: 3, rating_scale: null,
  notes: null, duration_sec: null, seq_index: 0, created_at: '2026-12-01T10:00:00Z', ...over,
});
const unit = (exercises: Record<string, unknown>[]) => ({
  id: 'u1', owner_id: 'o1', dog_id: 'd1', status: 'completed', description: 'x', exercises,
}) as unknown as TrainingUnit;

describe('Fingerabdruck einer Einheit', () => {
  it('leere neue Spalte ändert den Fingerabdruck nicht (alter Entwurf bleibt speicherbar)', () => {
    const before = trainingUnitFingerprint(unit([exercise()]));
    expect(trainingUnitFingerprint(unit([exercise({ assessment: null })]))).toBe(before);
    expect(trainingUnitFingerprint(unit([exercise({ assessment: undefined })]))).toBe(before);
  });

  it('eine gesetzte Einschätzung ist eine echte Änderung', () => {
    const before = trainingUnitFingerprint(unit([exercise({ assessment: null })]));
    expect(trainingUnitFingerprint(unit([exercise({ assessment: 'gut' })]))).not.toBe(before);
    expect(trainingUnitFingerprint(unit([exercise({ assessment: 'gut' })])))
      .not.toBe(trainingUnitFingerprint(unit([exercise({ assessment: 'schwierig' })])));
  });

  it('andere leere Felder zählen wie bisher mit (bestehende Fingerabdrücke bleiben gleich)', () => {
    const full = trainingUnitFingerprint(unit([exercise()]));
    expect(full).toContain('"notes":null');
    expect(full).toContain('"rating_scale":null');
    expect(full).not.toContain('assessment');
    const { notes: _n, ...noNotes } = exercise();
    expect(trainingUnitFingerprint(unit([noNotes]))).not.toBe(full);
  });

  it('echte Änderungen und die Reihenfolge werden weiterhin erkannt', () => {
    const a = exercise(); const b = exercise({ id: 'e2', exercise_name: 'Sitz', seq_index: 1 });
    expect(trainingUnitFingerprint(unit([a, b]))).toBe(trainingUnitFingerprint(unit([b, a])));
    expect(trainingUnitFingerprint(unit([exercise({ rating: 4 })]))).not.toBe(trainingUnitFingerprint(unit([a])));
    expect(trainingUnitFingerprint(unit([a]))).not.toBe(trainingUnitFingerprint(unit([a, b])));
  });
});
