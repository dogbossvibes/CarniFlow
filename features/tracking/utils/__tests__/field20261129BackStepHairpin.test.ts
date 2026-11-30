// Feldaufnahme 2026-11-29 (12 Referenzwinkel, 2 Abrisse, 17 Gegenstände): zwei Erkenner-Fehler.
//
//  1. Rückschritt am Gegenstand (~55–61 m): Die Legerin trat beim Ablegen ~2,5 m zurück.
//     Der Regelpfad meldete daraus spitz_links (Scheitel 52) UND spitz_rechts (Scheitel 55),
//     Innenwinkel 7,6° bzw. 4°, gemeinsamer Schenkel 2,46 m. Die Linie ist dort gerade.
//     → `short_reversal`: Beinahe-Umkehr braucht beide Schenkel ≥ REVERSAL_MIN_LEG_M.
//  2. Verpasste Haarnadel (~229 m): 12 s Stillstand am Scheitel, davon 8 s ohne GPS-Fix.
//     Der Lege-Prozessor wertete das als Unterbrechung und begann den Detektor-Puffer
//     zwischen Punkt 214 und 215 neu — der Scheitel lag auf der Abschnittsgrenze und war
//     in keinem Abschnitt messbar. Mit fortlaufendem Puffer (Korrektur in
//     layProcessingSession, siehe isStationaryFixGap) erkennt der UNVERÄNDERTE Erkenner
//     die Haarnadel stabil. Dieser Test hält beides fest.
//
// Fixture: datenschutzreduziert (relative x/y/tMs, keine Geo-Koordinaten, keine Marker).
import * as fs from 'fs';
import * as path from 'path';
import { capturedDetectorBuffer } from './helpers/realSessionFixture';
import { fuseTurns } from '../turnFusion';
import {
  evaluateShortLegCorner, detectShortLegCorners, REVERSAL_MIN_LEG_M, type ShortLegPoint,
} from '../shortLegCornerDetection';
import { isStationaryFixGap, STATIONARY_GAP_MAX_DISPLACEMENT_M, STATIONARY_GAP_MAX_MS } from '../trackContinuity';

interface Excerpt { fromIndex: number; points: { x: number; y: number; accuracy: number; tMs: number }[] }
const FIXTURE = path.join(__dirname, 'fixtures', 'field20261129', 'backstep-and-hairpin.json');
const fixture = JSON.parse(fs.readFileSync(FIXTURE, 'utf8')) as { backStep: Excerpt; hairpin: Excerpt };
// cumDist fortlaufend aus x/y — so, wie ihn der Detektor-Puffer ohne Teilung führt.
const buffer = (e: Excerpt): ShortLegPoint[] => capturedDetectorBuffer(e.points);
const at = (e: Excerpt, recordingIndex: number) => recordingIndex - e.fromIndex;

describe('Feldaufnahme 2026-11-29', () => {
  test('Fixture ist datenschutzreduziert', () => {
    const json = fs.readFileSync(FIXTURE, 'utf8');
    expect(json).not.toMatch(/"(?:lat|lng|latitude|longitude|markerKey|sessionId|userId|email)"/i);
    expect(json).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
  });

  describe('Rückschritt am Gegenstand', () => {
    const pts = buffer(fixture.backStep);
    const i52 = at(fixture.backStep, 52), i55 = at(fixture.backStep, 55);

    test('beide Umkehr-Scheitel werden als Rückschritt verworfen', () => {
      for (const i of [i52, i55]) {
        const c = evaluateShortLegCorner(pts, i, -Infinity);
        expect(c.accepted).toBe(false);
        expect(c.diagnostics.rejectReason).toBe('short_reversal');
        expect(c.diagnostics.interiorAngleDeg!).toBeLessThan(15);
        expect(Math.min(c.diagnostics.legBeforeM!, c.diagnostics.legAfterM!)).toBeLessThan(REVERSAL_MIN_LEG_M);
      }
    });

    test('kein Winkel in irgendeiner Auswertung (jedes Präfix des Puffers)', () => {
      for (let n = i52 + 2; n <= pts.length; n++) expect(fuseTurns(pts.slice(0, n)).corners).toEqual([]);
    });
  });

  describe('Haarnadel mit Messlücke im Stand', () => {
    const pts = buffer(fixture.hairpin);
    const apex = at(fixture.hairpin, 214);

    test('mit fortlaufendem Puffer: Spitzwinkel rechts am Scheitel, ab ~4 m danach in JEDER Auswertung', () => {
      const firstN = at(fixture.hairpin, 219);
      for (let n = firstN; n <= pts.length; n++) {
        const corners = fuseTurns(pts.slice(0, n)).corners;
        expect(corners.map(c => c.kind)).toEqual(['spitz_rechts']);
        expect(Math.abs(corners[0].apexIndex - apex)).toBeLessThanOrEqual(1);
      }
    });

    test('so wie die Aufnahme den Puffer teilte, ist der Scheitel in keinem Abschnitt messbar (Ursache)', () => {
      const split = apex + 1;
      const first = detectShortLegCorners(pts.slice(0, split)).corners;
      const second = detectShortLegCorners(pts.slice(split)).corners;
      expect(first).toEqual([]);
      expect(second).toEqual([]);
    });
  });
});

describe('isStationaryFixGap', () => {
  test('nur kurze Zeitlücke ohne nennenswerten Versatz', () => {
    expect(isStationaryFixGap(0, 8000, 0.4)).toBe(true);                       // Feldfall
    expect(isStationaryFixGap(0, 5000, 0.4)).toBe(false);                      // keine Lücke (≤ 5 s)
    expect(isStationaryFixGap(0, 8000, STATIONARY_GAP_MAX_DISPLACEMENT_M + 0.1)).toBe(false);
    expect(isStationaryFixGap(0, STATIONARY_GAP_MAX_MS + 1, 0.4)).toBe(false);
    expect(isStationaryFixGap(null, 8000, 0.4)).toBe(false);
    expect(isStationaryFixGap(0, 8000, Number.NaN)).toBe(false);
  });
});
