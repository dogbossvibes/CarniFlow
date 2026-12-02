import { mergeGround, type GroundState } from '../exams/groundMerge';

const P = [{ lat: 47, lng: 8 }, { lat: 47, lng: 8.001 }, { lat: 47.001, lng: 8.001 }];
const f = (id: string, over: Record<string, unknown> = {}) => ({ fieldId: id, label: id.toUpperCase(), polygon: P, entryId: null, layerUserId: null,
  layAt: null, searchAt: null, note: null, start: null, ...over });
const T = { barriers: [], access: null, windFrom: null, firstLeg: null };
const base: GroundState = { outline: P, permissionOk: false, terrain: T, fields: [f('a'), f('b'), f('c')] };
const withField = (s: GroundState, id: string, over: Record<string, unknown>) => ({ ...s, fields: s.fields.map(x => (x.fieldId === id ? { ...x, ...over } : x)) });

it('verschiedene Felder: beide Änderungen bleiben, kein Hinweis', () => {
  const mine = withField(base, 'a', { layAt: '07:30' });
  const theirs = withField({ ...base, permissionOk: true }, 'b', { note: 'Graben' });
  const r = mergeGround(base, mine, theirs);
  expect(r.conflicts).toEqual([]);
  expect(r.merged.permissionOk).toBe(true);
  expect(r.merged.fields.map(x => [x.layAt, x.note])).toEqual([['07:30', null], [null, 'Graben'], [null, null]]);
});

it('dasselbe Feld: meine Version bleibt, mit Hinweis; gleiche Änderung ist kein Konflikt', () => {
  const r = mergeGround(base, withField(base, 'a', { layAt: '07:30' }), withField(base, 'a', { layAt: '08:00' }));
  expect(r.conflicts).toEqual([{ kind: 'field', fieldId: 'a', label: 'A' }]);
  expect(r.merged.fields[0].layAt).toBe('07:30');
  expect(mergeGround(base, withField(base, 'a', { layAt: '07:30' }), withField(base, 'a', { layAt: '07:30' })).conflicts).toEqual([]);
});

it('neu eingeteilt: wer teilt, gibt die Felder vor; beide teilen = Hinweis', () => {
  const mine = { ...base, fields: [f('x'), f('y')] };
  const theirs = withField(base, 'c', { note: 'weg' });
  const r = mergeGround(base, mine, theirs);
  expect(r.merged.fields.map(x => x.fieldId)).toEqual(['x', 'y']);
  expect(r.conflicts).toEqual([{ kind: 'field', fieldId: 'c', label: 'C' }]);       // geändertes Feld entfernt → Hinweis
  const other = { ...base, fields: [f('p')] };
  const theirSplit = mergeGround(base, withField(base, 'a', { note: 'n' }), other);
  expect(theirSplit.merged.fields.map(x => x.fieldId)).toEqual(['p']);
  expect(theirSplit.conflicts).toEqual([{ kind: 'field', fieldId: 'a', label: 'A' }]);
  const both = mergeGround(base, mine, other);
  expect(both.merged.fields.map(x => x.fieldId)).toEqual(['x', 'y']);
  expect(both.conflicts).toEqual([{ kind: 'outline' }]);
});

it('Gelände und Erlaubnis werden ebenfalls abgeglichen; Start nie doppelt', () => {
  const mine = { ...withField(base, 'a', { entryId: 'e1' }), terrain: { ...T, windFrom: 270 } };
  const theirs = { ...withField(base, 'b', { entryId: 'e1' }), terrain: { ...T, windFrom: 90 } };
  const r = mergeGround(base, mine, theirs);
  expect(r.conflicts).toEqual([{ kind: 'terrain' }]);
  expect(r.merged.terrain.windFrom).toBe(270);
  expect(r.merged.fields.map(x => x.entryId)).toEqual(['e1', null, null]);
});
