import {
  areaM2, badTimes, checkField, distanceToFieldM, fieldExtentM, fieldLabel, fieldsFromSplit, hasTrackKind, myFields, splitIntoFields, suggestLayAt,
} from '../exams/groundLogic';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
// Rechteck etwa 300 m (Ost) × 100 m (Nord) bei Zürich.
const LAT = 47.4, LNG = 8.5;
const dLat = (m: number) => m / 110_540, dLng = (m: number) => m / (Math.cos((LAT * Math.PI) / 180) * 111_320);
const rect = (w: number, h: number, x0 = 0, y0 = 0) => [
  { lat: LAT + dLat(y0), lng: LNG + dLng(x0) }, { lat: LAT + dLat(y0), lng: LNG + dLng(x0 + w) },
  { lat: LAT + dLat(y0 + h), lng: LNG + dLng(x0 + w) }, { lat: LAT + dLat(y0 + h), lng: LNG + dLng(x0) },
];
const field = (over: Record<string, unknown> = {}) => ({ fieldId: 'f1', label: 'A', polygon: rect(100, 100), entryId: null, layerUserId: null,
  layAt: null, searchAt: null, note: null, start: null, ...over });

it('berechnet die Fläche und teilt sie in gleich grosse Felder', () => {
  const outline = rect(300, 100);
  expect(areaM2(outline)).toBeCloseTo(30_000, -2);
  const parts = splitIntoFields(outline, 3);
  expect(parts).toHaveLength(3);
  const areas = parts.map(areaM2);
  expect(areas.reduce((a, b) => a + b, 0)).toBeCloseTo(30_000, -2);
  for (const a of areas) expect(a).toBeCloseTo(10_000, -2);
  // Streifen quer zur langen Seite: jedes Feld etwa 100 × 100 m
  const ext = fieldExtentM(parts[0]);
  expect(ext.long).toBeCloseTo(100, -1);
  expect(ext.short).toBeCloseTo(100, -1);
  expect(splitIntoFields(outline.slice(0, 2), 3)).toEqual([]);
  expect(splitIntoFields(outline, 0)).toEqual([]);
});

it('misst den Abstand zum Feld (0 im Feld)', () => {
  const poly = rect(100, 100);
  expect(distanceToFieldM({ lat: LAT + dLat(50), lng: LNG + dLng(50) }, poly)).toBe(0);
  expect(distanceToFieldM({ lat: LAT + dLat(50), lng: LNG + dLng(150) }, poly)).toBeCloseTo(50, 0);
  expect(distanceToFieldM({ lat: LAT, lng: LNG }, [])).toBe(Infinity);
});

it('Liegezeit-Vorschlag und grobe Feldprüfung aus der Prüfungsvorlage', () => {
  expect(suggestLayAt('09:30', 'igp', '3')).toMatch(/^\d{2}:\d{2}$/);
  expect(suggestLayAt('09:30', 'igp', '3')! < '09:30').toBe(true);
  expect(suggestLayAt('09:30', 'bh', null)).toBeNull();
  expect(suggestLayAt('9:30', 'igp', '1')).toBeNull();
  expect(suggestLayAt('00:05', 'igp', '3')).toBeNull();          // nicht über Mitternacht zurück
  expect(checkField(rect(200, 100), 'igp', '1').check).toBe('ok');
  expect(checkField(rect(20, 20), 'igp', '3').check).toBe('small');
  expect(checkField(rect(200, 100), 'fh', '1')).toEqual({ check: 'unknown', legM: null });
});

it('Felder benennen, Starts der Reihe nach zuteilen, eigene Felder finden', () => {
  expect([0, 1, 25, 26, 27].map(fieldLabel)).toEqual(['A', 'B', 'Z', 'AA', 'AB']);
  let n = 0;
  const fields = fieldsFromSplit([rect(10, 10), rect(10, 10), rect(10, 10)],
    [{ entryId: 'e-bh', examType: 'bh' }, { entryId: 'e1', examType: 'igp' }, { entryId: 'e2', examType: 'fh' }], () => `id${++n}`);
  expect(fields.map(f => [f.fieldId, f.label, f.entryId])).toEqual([['id1', 'A', 'e1'], ['id2', 'B', 'e2'], ['id3', 'C', null]]);
  const mine = myFields([field({ fieldId: 'a', layerUserId: 'me' }), field({ fieldId: 'b', entryId: 'e1' }), field({ fieldId: 'c', entryId: 'e2' })], 'me',
    [{ entryId: 'e1', handlerUserId: 'me' }, { entryId: 'e2', handlerUserId: 'bea' }]);
  expect(mine.map(m => [m.field.fieldId, m.role])).toEqual([['a', 'layer'], ['b', 'handler']]);
  expect(myFields([field({ layerUserId: 'me' })], null, [])).toEqual([]);
  expect(hasTrackKind(['bh', 'igp'])).toBe(true);
  expect(hasTrackKind(['bh', 'other'])).toBe(false);
});

it('erkennt ungültige Zeiten, leere sind erlaubt', () => {
  expect(badTimes([field({ layAt: '08:30', searchAt: '' })])).toBe(false);
  expect(badTimes([field({ searchAt: '24:00' })])).toBe(true);
  expect(badTimes([field({ layAt: '8:3' })])).toBe(true);
});
