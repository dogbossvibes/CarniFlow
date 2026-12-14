import { trainingUnitFingerprint, trainingUnitFingerprintMatches } from '../retry';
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

// Regression Review Charge 66 (Gegenrichtung): Eine ältere App-Version, die NACH der Migration
// «Bearbeiten» öffnet, speichert den Fingerabdruck mit "assessment":null. Die neue App muss
// diesen Entwurf ebenfalls als unverändert erkennen.
describe('Fingerabdruck vergleichen (alte und neue Schreibweise)', () => {
  const afterMigration = unit([exercise({ assessment: null })]);
  const oldAppAfterMigration = JSON.stringify({ placeholder: true });

  it('Entwurf einer älteren App nach der Migration (mit "assessment":null) passt', () => {
    // So rechnete die ältere App: alle gelieferten Felder, auch die leere neue Spalte (Schlüssel sortiert, assessment zuerst).
    const legacy = trainingUnitFingerprint(afterMigration).replace('{"created_at"', '{"assessment":null,"created_at"');
    expect(legacy).toContain('"assessment":null');
    expect(legacy).not.toBe(trainingUnitFingerprint(afterMigration));
    expect(trainingUnitFingerprintMatches(afterMigration, legacy)).toBe(true);
  });

  it('Entwurf von vor der Migration (ohne das Feld) und heutiger Fingerabdruck passen', () => {
    const before = trainingUnitFingerprint(unit([exercise()]));
    expect(trainingUnitFingerprintMatches(afterMigration, before)).toBe(true);
    expect(trainingUnitFingerprintMatches(afterMigration, trainingUnitFingerprint(afterMigration))).toBe(true);
  });

  it('echte Änderungen passen in keiner Schreibweise', () => {
    const changed = unit([exercise({ assessment: null, rating: 4 })]);
    const legacy = trainingUnitFingerprint(afterMigration).replace('{"created_at"', '{"assessment":null,"created_at"');
    expect(trainingUnitFingerprintMatches(changed, legacy)).toBe(false);
    expect(trainingUnitFingerprintMatches(changed, trainingUnitFingerprint(afterMigration))).toBe(false);
    expect(trainingUnitFingerprintMatches(unit([exercise({ assessment: 'gut' })]), legacy)).toBe(false);
  });

  it('fehlender oder fremder Fingerabdruck passt nie', () => {
    expect(trainingUnitFingerprintMatches(afterMigration, undefined)).toBe(false);
    expect(trainingUnitFingerprintMatches(afterMigration, '')).toBe(false);
    expect(trainingUnitFingerprintMatches(afterMigration, oldAppAfterMigration)).toBe(false);
  });
});
