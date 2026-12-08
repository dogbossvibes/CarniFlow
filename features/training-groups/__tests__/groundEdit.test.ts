jest.mock('@/lib/supabase', () => ({ supabase: {} }));
import { edgeMidpoints, emptyHistory, groundSteps, insertPoint, perimeterM, record, redo, removePoint, undo } from '../exams/groundEdit';
import type { GroundField } from '@/features/tracking-exchange/groups/groundService';

const sq = [{ lat: 47, lng: 7 }, { lat: 47, lng: 7.001 }, { lat: 47.001, lng: 7.001 }, { lat: 47.001, lng: 7 }];
const field = (p: Partial<GroundField> = {}): GroundField => ({ fieldId: 'f', label: 'A', polygon: sq, entryId: null, layerUserId: null, layAt: null, searchAt: null, note: null, start: null, ...p });

describe('groundEdit', () => {
  it('löscht und fügt Eckpunkte ein, ohne die Eingabe zu verändern', () => {
    const copy = JSON.parse(JSON.stringify(sq));
    expect(removePoint(sq, 1)).toEqual([sq[0], sq[2], sq[3]]);
    expect(removePoint(sq, 9)).toEqual(sq);
    const p = { lat: 47.0005, lng: 7.002 };
    expect(insertPoint(sq, 1, p)).toEqual([sq[0], sq[1], p, sq[2], sq[3]]);
    expect(insertPoint(sq, 3, p)).toEqual([...sq, p]);
    expect(sq).toEqual(copy);
  });

  it('Zwischenpunkte: geschlossene Fläche hat so viele Kanten wie Ecken', () => {
    expect(edgeMidpoints(sq)).toHaveLength(4);
    expect(edgeMidpoints(sq)[3].p).toEqual({ lat: 47.0005, lng: 7 });
    expect(edgeMidpoints(sq.slice(0, 2))).toHaveLength(1);
    expect(edgeMidpoints(sq.slice(0, 1))).toHaveLength(0);
  });

  it('Umfang eines Quadrats von rund 76 × 111 m', () => {
    expect(Math.round(perimeterM(sq))).toBeGreaterThan(370);
    expect(Math.round(perimeterM(sq))).toBeLessThan(380);
  });

  it('Rückgängig und Wiederholen bis zum gespeicherten Stand', () => {
    let h = emptyHistory<string | null>();
    h = record(h, null); h = record(h, 'a');
    const u1 = undo(h, 'b')!; expect(u1.value).toBe('a');
    const u2 = undo(u1.history, u1.value)!; expect(u2.value).toBeNull();
    expect(undo(u2.history, u2.value)).toBeNull();
    const r1 = redo(u2.history, u2.value)!; expect(r1.value).toBe('a');
    const r2 = redo(r1.history, r1.value)!; expect(r2.value).toBe('b');
    expect(record(r1.history, 'x').future).toEqual([]);
  });

  it('Schritte: Sperrlinien sind freiwillig, aktueller Schritt ist der erste offene Pflichtschritt', () => {
    const none = groundSteps({ outline: [], fields: [], barriers: [], access: null }, 3);
    expect(none.map(s => s.state)).toEqual(['current', 'todo', 'todo', 'todo', 'todo']);
    const drawn = groundSteps({ outline: sq, fields: [], barriers: [], access: null }, 3);
    expect(drawn.map(s => s.state)).toEqual(['done', 'optional', 'current', 'todo', 'todo']);
    const done = groundSteps({ outline: sq, fields: [field({ sketch: { points: sq, articles: [] }, entryId: 'e', layerUserId: 'u' })], barriers: [], access: sq[0] }, 1);
    expect(done.map(s => s.state)).toEqual(['done', 'done', 'done', 'done', 'done']);
    expect(done[2]).toMatchObject({ n: 1, of: 1 });
  });
});
