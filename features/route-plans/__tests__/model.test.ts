import {
  averagePace, closingM, editRoute, estimateMin, expandedPath, kmMarks, lineM, parsePlannedSummary, parseRoutePlan, parseSnapshot,
  planProgress, routeLengthM, RoutePlanError, segmentM, summaryOf, validateRoutePlan, type LatLng, type RouteEdit,
} from '../model';

// Gerade Strecke nach Norden: 0,001° Breite ≈ 111,2 m.
const A: LatLng = { latitude: 47.0, longitude: 8.5 };
const B: LatLng = { latitude: 47.009, longitude: 8.5 };   // ≈ 1000 m nördlich von A
const C: LatLng = { latitude: 47.009, longitude: 8.5132 }; // ≈ 1000 m östlich von B

describe('Länge', () => {
  it('misst Luftlinie in Metern', () => {
    expect(segmentM(A, B)).toBeGreaterThan(995);
    expect(segmentM(A, B)).toBeLessThan(1006);
  });
  it('Runde schliesst zum Start, Hin & zurück verdoppelt', () => {
    const line = routeLengthM([A, B, C], 'line');
    expect(routeLengthM([A, B, C], 'outBack')).toBeCloseTo(line * 2, 6);
    expect(routeLengthM([A, B, C], 'loop')).toBeCloseTo(line + closingM([A, B, C]), 6);
    expect(expandedPath([A, B, C], 'loop')).toHaveLength(4);
    expect(expandedPath([A, B, C], 'outBack')).toEqual([A, B, C, B, A]);
  });
  it('km-Marken liegen bei vollen Kilometern', () => {
    const marks = kmMarks(expandedPath([A, B, C], 'line'));
    expect(marks.map(m => m.km)).toEqual([1, 2]);
    expect(segmentM(A, marks[0].at)).toBeCloseTo(1000, -1);
  });
});

describe('Unterwegs: Stelle auf der Strecke', () => {
  const path = expandedPath([A, B], 'outBack'); // hin 1000 m, zurück 1000 m
  const mid = { latitude: 47.0045, longitude: 8.5 };
  it('Hinweg: nimmt die Stelle, die zur gelaufenen Distanz passt', () => {
    const p = planProgress(path, mid, 480)!;
    expect(p.alongM).toBeGreaterThan(450);
    expect(p.alongM).toBeLessThan(560);
  });
  it('Rückweg auf demselben Weg: springt nicht auf den Hinweg', () => {
    const p = planProgress(path, mid, 1520)!;
    expect(p.alongM).toBeGreaterThan(1450);
    expect(p.alongM).toBeLessThan(1560);
  });
  it('neben der Strecke (über 60 m): null, keine Warnung', () => {
    expect(planProgress(path, { latitude: 47.0045, longitude: 8.502 }, 500)).toBeNull();
  });
  it('knapp daneben zählt noch', () => {
    const p = planProgress(path, { latitude: 47.0045, longitude: 8.5005 }, 500)!;
    expect(p.offM).toBeGreaterThan(30);
    expect(p.offM).toBeLessThan(45);
  });
});

describe('Bearbeiten', () => {
  const empty: RouteEdit = { points: [], undo: [], selected: null };
  it('setzen, verschieben, löschen, rückgängig', () => {
    let s = editRoute(empty, { type: 'add', point: A });
    s = editRoute(s, { type: 'add', point: B });
    s = editRoute(s, { type: 'move', index: 1, point: C });
    expect(s.points).toEqual([A, C]);
    s = editRoute(s, { type: 'remove' }); // ohne Auswahl: letzter Punkt
    expect(s.points).toEqual([A]);
    s = editRoute(s, { type: 'undo' });
    expect(s.points).toEqual([A, C]);
    s = editRoute(s, { type: 'select', index: 0 });
    s = editRoute(s, { type: 'remove' });
    expect(s.points).toEqual([C]);
  });
  it('ignoriert ungültige Punkte', () => {
    expect(editRoute(empty, { type: 'add', point: { latitude: NaN, longitude: 1 } })).toBe(empty);
    expect(editRoute(empty, { type: 'add', point: { latitude: 89, longitude: 1 } })).toBe(empty);
  });
});

describe('Lesen und Prüfen', () => {
  const plan = { id: 'abc-1', name: ' Waldrunde ', shape: 'loop' as const, points: [A, B, C], updatedAt: 5 };
  it('liest robust und verwirft Unbrauchbares', () => {
    expect(parseRoutePlan(plan)).toEqual({ ...plan, name: 'Waldrunde' });
    expect(parseRoutePlan({ ...plan, shape: 'x' })!.shape).toBe('line');
    expect(parseRoutePlan({ ...plan, points: [A] })).toBeNull();
    expect(parseRoutePlan({ ...plan, id: '../x' })).toBeNull();
    expect(parseRoutePlan({ ...plan, name: '  ' })).toBeNull();
    expect(parseRoutePlan(null)).toBeNull();
  });
  it('validiert vor dem Speichern', () => {
    expect(() => validateRoutePlan({ ...plan, name: '' })).toThrow(RoutePlanError);
    expect(() => validateRoutePlan({ ...plan, points: [A, { latitude: 47.00001, longitude: 8.5 }], shape: 'line' })).toThrow('SHORT');
    expect(() => validateRoutePlan({ ...plan, points: [A, { latitude: NaN, longitude: 0 }, B] })).toThrow('POINTS');
  });
  it('Kopie im Aufnahme-Puffer und Zusammenfassung', () => {
    expect(parseSnapshot(undefined)).toBeNull(); // ältere Puffer
    expect(parseSnapshot({ id: 'abc-1', name: 'R', shape: 'line', points: [A, B] })).toEqual({ id: 'abc-1', name: 'R', shape: 'line', points: [A, B] });
    const sum = summaryOf({ name: 'R', shape: 'outBack', points: [A, B] });
    expect(sum.distanceM).toBe(Math.round(lineM([A, B]) * 2));
    expect(sum).not.toHaveProperty('points'); // nie Koordinaten in den gespeicherten Lauf
    expect(parsePlannedSummary(sum)).toEqual(sum);
    expect(parsePlannedSummary(undefined)).toBeNull();
    expect(parsePlannedSummary({ name: 'x', distanceM: -1 })).toBeNull();
  });
});

describe('Zeit-Schätzung', () => {
  it('aus eigenem Tempo', () => {
    expect(estimateMin(4340, 325)).toBe(24);
    expect(averagePace([{ distanceM: 5000, durationS: 1500 }, { distanceM: 100, durationS: 600 }])).toEqual({ paceSecPerKm: 300, runs: 1 });
    expect(averagePace([])).toBeNull();
  });
});
