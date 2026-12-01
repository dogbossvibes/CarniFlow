/**
 * Gegenstand am Winkel: Das Verweisen an einem gefundenen Gegenstand direkt am Winkel
 * zählt nicht als Suchzeit (Feldfall 2026-11-29: 66–104 s «Lange gesucht»).
 * Winkel ohne Gegenstand müssen exakt gleich bewertet werden wie bisher.
 */
import {
  analyzeCornersV3, classifyAnalyticsSamples, computeTrackAnalyticsV3, TRACK_ANALYSIS_THRESHOLDS,
} from '@/features/tracking/engine/trackAnalyticsV3';
import type { AnalyticsObjectInput, AnalyticsSample, TrackAnalyticsInput } from '@/features/tracking/engine/trackAnalytics';

const sample = (atM: number, tSec: number, devM = 0.5, speedMps: number | null = 1, extra: Partial<AnalyticsSample> = {}): AnalyticsSample => ({
  atM, tSec, devM, speedMps, confidence: 0.95, accuracyM: 5, geometryAccepted: true,
  motionConfidence: 0.9, fusionClassification: 'gps_only', ...extra,
});

/**
 * Wie der Search-Recorder im Stand: Fusion «stationary» → Geometrie eingefroren
 * (atM = maxCursor), speedMps null, geometryAccepted false.
 */
const stationary = (atM: number, tSec: number): AnalyticsSample => sample(atM, tSec, 0.6, null, {
  geometryAccepted: false, fusionClassification: 'stationary',
});

const CORNER_AT = 20;
const corner = [{ atM: CORNER_AT, angleKind: 'links' as const }];
const object = (over: Partial<AnalyticsObjectInput> = {}): AnalyticsObjectInput => ({
  objectId: 'g1', objectIndex: 1, atM: 21, material: 'leder', found: true, legIndex: 2, ...over,
});

/** Gehen bis zum Winkel, `dwellSec` s Verweisen am Gegenstand (21 m), dann weiter auf dem neuen Schenkel. */
function fieldRun(dwellSec: number): AnalyticsSample[] {
  const points: AnalyticsSample[] = [];
  for (let t = 0; t <= 21; t++) points.push(sample(t, t));
  for (let t = 22; t < 22 + dwellSec; t++) points.push(stationary(21, t));
  const resume = 22 + dwellSec;
  for (let k = 0; k < 20; k++) points.push(sample(22 + k, resume + k));
  return points;
}

const input = (samples: AnalyticsSample[], objects: AnalyticsObjectInput[], extras: Partial<TrackAnalyticsInput> = {}): TrackAnalyticsInput => ({
  samples, corners: corner, objects, breaks: [], trackLengthM: 45, durationS: samples.at(-1)?.tSec ?? 0, ...extras,
});

describe('Gegenstand am Winkel – Verweilen zählt nicht als Suchzeit', () => {
  it('Schwelle «am Winkel» liegt zentral in TRACK_ANALYSIS_THRESHOLDS', () => {
    expect(TRACK_ANALYSIS_THRESHOLDS.objectAtCornerMaxM).toBe(8);
  });

  it('Feldfall: ohne Gegenstand «Lange gesucht», mit gefundenem Gegenstand bereinigt', () => {
    const classified = classifyAnalyticsSamples(fieldRun(60));
    const without = analyzeCornersV3(classified, corner)[0];
    expect(without.interpretation).toBe('longer_search_phase');
    expect(without.stabilizationTimeSec).toBeGreaterThanOrEqual(60);
    expect(without.objectDwellExcludedSec).toBeUndefined();

    const withObject = analyzeCornersV3(classified, corner, [object()])[0];
    expect(withObject.objectDwellExcludedSec).toBeGreaterThanOrEqual(58);
    expect(withObject.stabilizationTimeSec).toBeLessThan(6);
    expect(withObject.interpretation).not.toBe('longer_search_phase');
    expect(withObject.interpretation).not.toBe('not_reliably_assessable');
    // Abgezogen wird nur Verweilzeit: bereinigte + abgezogene Zeit übersteigt die gemessene nie.
    // (Die Messlücke im Stand trennt den Lauf nicht mehr, daher gilt die Rückkehr 2 s früher.)
    expect((withObject.stabilizationTimeSec ?? 0) + (withObject.objectDwellExcludedSec ?? 0))
      .toBeLessThanOrEqual(without.stabilizationTimeSec ?? 0);
  });

  it('langes Verweilen (100 s) bleibt ebenfalls bereinigt', () => {
    const result = analyzeCornersV3(classifyAnalyticsSamples(fieldRun(100)), corner, [object()])[0];
    expect(result.objectDwellExcludedSec).toBeGreaterThanOrEqual(98);
    expect(result.interpretation).not.toBe('longer_search_phase');
  });

  it('nicht gefundener Gegenstand, Gegenstand weiter als 8 m und Trainingsjoker ändern nichts', () => {
    const classified = classifyAnalyticsSamples(fieldRun(60));
    const baseline = analyzeCornersV3(classified, corner)[0];
    expect(analyzeCornersV3(classified, corner, [object({ found: false })])[0]).toEqual(baseline);
    expect(analyzeCornersV3(classified, corner, [object({ atM: CORNER_AT + 9 })])[0]).toEqual(baseline);
    expect(analyzeCornersV3(classified, corner, [object({ atM: CORNER_AT - 9 })])[0]).toEqual(baseline);
  });

  it('Verweilen vor der Ankunft am Winkel wird nicht abgezogen (Gegenstand 6 m davor)', () => {
    const points: AnalyticsSample[] = [];
    for (let t = 0; t <= 14; t++) points.push(sample(t, t));
    for (let t = 15; t < 75; t++) points.push(stationary(14, t));
    for (let k = 0; k < 25; k++) points.push(sample(15 + k, 75 + k));
    const classified = classifyAnalyticsSamples(points);
    const withObject = analyzeCornersV3(classified, corner, [object({ atM: 14 })])[0];
    // Das Verweilen liegt vor der Ankunft am Winkel: nichts abzuziehen, Bewertung wie ohne Gegenstand.
    expect(withObject).toEqual(analyzeCornersV3(classified, corner)[0]);
  });

  it('Winkel ohne Gegenstand bleibt unverändert, auch wenn ein anderer Winkel einen hat', () => {
    const points: AnalyticsSample[] = [];
    for (let t = 0; t <= 21; t++) points.push(sample(t, t));
    for (let t = 22; t < 82; t++) points.push(stationary(21, t));
    // Zweiter Winkel bei 50 m mit kurzer Suchphase (Ausflug und Rückkehr), ohne Gegenstand.
    for (let k = 0; k < 40; k++) {
      const atM = 22 + k;
      const devM = atM >= 51 && atM <= 54 ? 4.5 + (atM - 51) : 0.5;
      points.push(sample(atM, 82 + k, devM));
    }
    const twoCorners = [...corner, { atM: 50, angleKind: 'rechts' as const }];
    const base = computeTrackAnalyticsV3({ ...input(points, []), corners: twoCorners, trackLengthM: 62 });
    const withObject = computeTrackAnalyticsV3({ ...input(points, [object()]), corners: twoCorners, trackLengthM: 62 });
    expect(withObject.corners[1]).toEqual(base.corners[1]);
    expect(withObject.corners[1].objectDwellExcludedSec).toBeUndefined();
    expect(withObject.corners[0].objectDwellExcludedSec).toBeGreaterThan(0);
  });

  it('Standdrift ausserhalb des Korridors während des Verweilens gilt nicht als Überschiessen', () => {
    const points: AnalyticsSample[] = [];
    for (let t = 0; t <= 21; t++) points.push(sample(t, t));
    // Zuverlässige Fixe im Stand, GPS driftet 5 m seitlich weg.
    for (let t = 22; t < 52; t++) points.push(sample(21, t, 5, 0));
    for (let k = 0; k < 20; k++) points.push(sample(22 + k, 52 + k));
    const classified = classifyAnalyticsSamples(points);
    const without = analyzeCornersV3(classified, corner)[0];
    expect(['likely_overshoot', 'reacquisition_required']).toContain(without.interpretation);
    const withObject = analyzeCornersV3(classified, corner, [object()])[0];
    expect(withObject.interpretation).not.toBe('likely_overshoot');
    expect(withObject.interpretation).not.toBe('reacquisition_required');
    expect(withObject.overshootM).toBe(0);
  });

  it('dünne Messfolge (alle 3 s): Bestätigungspunkte nach dem Stand zählen nicht als Suchzeit', () => {
    // Wie im Fährten-Simulator: Hundeführer kommt 2 m vor dem Winkel an, steht 100 s beim Hund
    // am Gegenstand 1 m nach dem Winkel und geht dann sauber auf dem neuen Schenkel weiter.
    const points: AnalyticsSample[] = [];
    for (let k = 0; k <= 6; k++) points.push(sample(k * 3, k * 3, 0.5, 1));        // bis 18 m, t 18
    for (let t = 21; t <= 121; t++) points.push(stationary(18, t));
    for (let k = 0; k < 10; k++) points.push(sample(22 + k * 2, 124 + k * 3, 1.5, 0.6));
    const classified = classifyAnalyticsSamples(points);
    const without = analyzeCornersV3(classified, corner)[0];
    expect(without.interpretation).toBe('longer_search_phase');
    const withObject = analyzeCornersV3(classified, corner, [object()])[0];
    expect(withObject.objectDwellExcludedSec).toBeGreaterThanOrEqual(100);
    expect(withObject.stabilizationTimeSec).toBeLessThan(6);
    expect(withObject.stabilizationDistanceM).toBeLessThan(6);
    expect(withObject.interpretation).not.toBe('longer_search_phase');
  });

  it('echte Suchphase nach dem Verweilen bleibt «Lange gesucht»', () => {
    // Nach dem Stand pendelt der Hundeführer 20 s ausserhalb des Korridors, ohne Fortschritt.
    const points: AnalyticsSample[] = [];
    for (let t = 0; t <= 21; t++) points.push(sample(t, t));
    for (let t = 22; t < 82; t++) points.push(stationary(21, t));
    for (let t = 82; t < 102; t++) points.push(sample(21, t, 6, 0.8));
    for (let k = 0; k < 20; k++) points.push(sample(22 + k, 102 + k));
    const result = analyzeCornersV3(classifyAnalyticsSamples(points), corner, [object()])[0];
    expect(result.objectDwellExcludedSec).toBeGreaterThan(50);
    expect(['longer_search_phase', 'reacquisition_required', 'likely_overshoot']).toContain(result.interpretation);
    expect(result.stabilizationTimeSec).toBeGreaterThanOrEqual(15);
  });

  /**
   * Simulatorbefund (#343): Im Stand ist die Position eingefroren. Der erste Messpunkt NACH dem
   * Stand liegt dem Winkel am nächsten und wird zur «Ankunft», der bestätigte Lauf auf der Linie
   * beginnt aber schon vor dem Stand. Früher änderte sich dadurch das Badge ohne Hinweis.
   */
  function lateArrivalRun(): AnalyticsSample[] {
    const points: AnalyticsSample[] = [];
    for (let t = 0; t <= 14; t += 2) points.push(sample(t, t));
    points.push(sample(16.5, 16, 2.4, 1));                  // 4,2 m vom Winkel
    points.push(sample(22.7, 18, 1.6, 0.9));                // 3,1 m vom Winkel, letzter Punkt vor dem Stand
    for (let t = 19; t <= 84; t++) points.push(stationary(22.7, t));
    points.push(sample(23, 86, 0, 0.7));                    // 3,0 m: wird zur «Ankunft»
    for (let k = 1; k <= 10; k++) points.push(sample(23 + k * 2, 86 + k * 2, 0.4, 1));
    return points;
  }

  it('späte «Ankunft» nach dem Stand: Abzug wird ausgewiesen, Hinweis erscheint', () => {
    const classified = classifyAnalyticsSamples(lateArrivalRun());
    const without = analyzeCornersV3(classified, corner)[0];
    const withObject = analyzeCornersV3(classified, corner, [object({ atM: 21.5 })])[0];
    expect(withObject.arrivalTSec).toBe(86);
    expect(withObject.interpretation).not.toBe(without.interpretation);
    expect(withObject.objectDwellExcludedSec).toBeGreaterThanOrEqual(60);
  });

  it('Regel: Hinweis genau dann, wenn der Gegenstand das Ergebnis ändert', () => {
    const scenarios: { points: AnalyticsSample[]; objects: AnalyticsObjectInput[] }[] = [
      { points: lateArrivalRun(), objects: [object({ atM: 21.5 })] },
      { points: fieldRun(60), objects: [object()] },
      { points: fieldRun(100), objects: [object()] },
      { points: fieldRun(60), objects: [object({ found: false })] },
      { points: fieldRun(60), objects: [object({ atM: CORNER_AT + 9 })] },
      { points: fieldRun(3), objects: [object()] },
      { points: fieldRun(0), objects: [object()] },
    ];
    for (const { points, objects } of scenarios) {
      const classified = classifyAnalyticsSamples(points);
      const without = analyzeCornersV3(classified, corner)[0];
      const withObject = analyzeCornersV3(classified, corner, objects)[0];
      const { objectDwellExcludedSec, ...rest } = withObject;
      const changed = JSON.stringify(rest) !== JSON.stringify(without);
      expect({ changed, hint: objectDwellExcludedSec != null && objectDwellExcludedSec > 0 })
        .toEqual({ changed, hint: changed });
    }
  });

  it('Punktzahl straft das Verweisen am Winkel nicht mehr ab', () => {
    const points = fieldRun(60);
    const without = computeTrackAnalyticsV3(input(points, []));
    const withObject = computeTrackAnalyticsV3(input(points, [object()]));
    expect(withObject.scoreBreakdown.corners).toBeGreaterThan(without.scoreBreakdown.corners ?? 0);
    expect(withObject.scoreBreakdown.stabilization).toBeGreaterThan(without.scoreBreakdown.stabilization ?? 0);
    expect(withObject.trackScore).toBeGreaterThan(without.trackScore);
  });

  it('ohne Gegenstände ist die gesamte Auswertung identisch zum bisherigen Aufruf', () => {
    const points = fieldRun(30);
    const viaCompute = computeTrackAnalyticsV3(input(points, []));
    expect(viaCompute.corners).toEqual(analyzeCornersV3(classifyAnalyticsSamples(points), corner));
    expect(viaCompute.corners.every(c => !('objectDwellExcludedSec' in c))).toBe(true);
  });
});
