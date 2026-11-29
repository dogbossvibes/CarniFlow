// Feldbefund 2026-11-29: Der QA-Export führte bei manuellen Abrissen/Sonderwinkeln
// den gespeicherten `markerKey` (Winkelart:Breite:Länge:Distanz) mit. Damit stand
// die echte Position in einer als anonym geltenden Datei.

import {
  buildQaTrackExport, serializeQaTrackExport, assertNoAbsoluteData,
  type RawLayPoint, type RawTrackMarker,
} from '@/features/tracking/utils/qaTrackExport';
import type { QaSessionCapture } from '@/features/tracking/utils/qaSessionCapture';

const LAT0 = 47.3769, LNG0 = 8.5417;
const T0 = 1_764_000_000_000;
const POINTS: RawLayPoint[] = Array.from({ length: 6 }, (_, i) => ({
  latitude: LAT0 + i * 0.00001, longitude: LNG0, accuracy: 4, timestamp: T0 + i * 2000,
}));
const MARKERS: RawTrackMarker[] = [];
const KEY = `abriss:${LAT0.toFixed(7)}:${LNG0.toFixed(7)}:12.3`;

function capture(): QaSessionCapture {
  return {
    captureVersion: 1,
    sessionLocalId: 'ts_local_1',
    durationMs: 10_000,
    counts: { rawFixes: 0, acceptedFixes: 0, rejectedFixes: 0, detectorPoints: 0, linePoints: 0 },
    distances: { rawPathM: 5, detectorPathM: 5, recordedLineM: 5, storeDistanceM: 5 },
    rawFixes: [], detectorPoints: [], linePoints: [], markers: [], autoDiagnostics: [],
    manualAngleGeometryDiagnostics: {
      truncated: false,
      markers: [{
        manualMarkerType: 'abriss', markerKey: KEY, geometryDirection: 'rechts', geometrySharpness: 'unresolved',
        geometryQuality: null, confidence: null, motionDirection: null, directionAgrees: null, classificationSource: 'manual',
      } as any],
    },
  } as unknown as QaSessionCapture;
}

describe('QA-Export ohne Marker-Schlüssel mit Position', () => {
  const exp = buildQaTrackExport('ts_local_1', POINTS, MARKERS, capture());
  const json = serializeQaTrackExport(exp);

  it('lässt markerKey weg und behält die übrige Diagnose', () => {
    expect(json).not.toContain('markerKey');
    expect(json).not.toContain(LAT0.toFixed(7));
    expect(json).not.toContain(LNG0.toFixed(7));
    const m = exp.manualAngleGeometryDiagnostics!.markers[0];
    expect(m.manualMarkerType).toBe('abriss');
    expect(m.geometryDirection).toBe('rechts');
    expect(m.classificationSource).toBe('manual');
    expect(() => assertNoAbsoluteData(exp)).not.toThrow();
  });

  it('verändert die Aufnahme selbst nicht (gespeicherte Daten bleiben)', () => {
    const c = capture();
    buildQaTrackExport('ts_local_1', POINTS, MARKERS, c);
    expect((c.manualAngleGeometryDiagnostics!.markers[0] as any).markerKey).toBe(KEY);
  });

  it('Sicherheitsnetz schlägt an, falls ein markerKey doch durchrutscht', () => {
    const leaky = { ...exp, manualAngleGeometryDiagnostics: capture().manualAngleGeometryDiagnostics };
    expect(() => assertNoAbsoluteData(leaky)).toThrow(/Marker-Schlüssel/);
  });
});
