/* eslint-disable import/first */
// Gleichzeitiges Bearbeiten des Steckbriefs: Versionsprüfung + Zusammenführen pro Feld.
// Simuliert die Tabelle dog_care_profiles mit einer Zeile, damit Versionsprüfung
// (updated_at), Einfügen und Zusammenführen wie auf dem Server wirken.
type Row = Record<string, unknown> & { updated_at: string };
let mockRow: Row | null = null;
const mockWrites: Record<string, unknown>[] = [];
const mockBeforeWrite: (() => void)[] = [];

jest.mock('@/lib/supabase', () => ({ supabase: {
  auth: { getUser: async () => ({ data: { user: { id: 'owner-1' } } }) },
  from: () => {
    const filters: Record<string, unknown> = {};
    let op: 'select' | 'update' | 'insert' = 'select';
    let payload: Record<string, unknown> = {};
    const run = () => {
      if (op !== 'select') mockBeforeWrite.shift()?.();
      if (op === 'select') return { data: mockRow ? { ...mockRow } : null, error: null };
      if (op === 'insert') {
        if (mockRow) return { data: null, error: { code: '23505', message: 'duplicate' } };
        mockRow = { ...(payload as Row) }; mockWrites.push(payload);
        return { data: { updated_at: mockRow.updated_at }, error: null };
      }
      const matches = !!mockRow && Object.entries(filters).every(([key, value]) => mockRow?.[key] === value);
      if (!matches || !mockRow) return { data: [], error: null };
      mockRow = { ...mockRow, ...payload } as Row; mockWrites.push(payload);
      return { data: [{ updated_at: mockRow.updated_at }], error: null };
    };
    const chain: Record<string, unknown> = {
      select: () => chain,
      insert: (value: Record<string, unknown>) => { op = 'insert'; payload = value; return chain; },
      update: (value: Record<string, unknown>) => { op = 'update'; payload = value; return chain; },
      eq: (key: string, value: unknown) => { filters[key] = value; return chain; },
      maybeSingle: async () => run(),
      then: (resolve: (value: unknown) => void) => resolve(run()),
    };
    return chain;
  },
} }));

import { mergeCareValues, normalizeCareInput, saveDogCareProfileChecked, type DogCareProfileInput } from '@/services/dogCareService';

const sheet = (patch: Partial<DogCareProfileInput> = {}): DogCareProfileInput => ({ ...normalizeCareInput({}), ...patch });
const stored = (patch: Partial<DogCareProfileInput>, version: string, extra: Record<string, unknown> = {}): Row =>
  ({ dog_id: 'd1', owner_id: 'owner-1', ...sheet(patch), care_commands: [{ name: 'Platz', verbal_cue: null, hand_signal: null }], updated_at: version, ...extra });
// Ein anderes Gerät speichert, während dieses noch bearbeitet.
const otherDeviceSaves = (patch: Partial<DogCareProfileInput>, version: string) => { mockRow = { ...(mockRow as Row), ...patch, updated_at: version }; };

beforeEach(() => { mockRow = null; mockWrites.length = 0; mockBeforeWrite.length = 0; });

describe('mergeCareValues', () => {
  it('takes fields changed only on the other device and keeps own changes', () => {
    const base = sheet({ feeding: 'A', daily_routine: 'R' });
    const result = mergeCareValues(base, sheet({ feeding: 'A2', daily_routine: 'R' }), sheet({ feeding: 'A', daily_routine: 'R2' }));
    expect(result.merged).toEqual(sheet({ feeding: 'A2', daily_routine: 'R2' }));
    expect(result.conflicts).toEqual([]);
    expect(result.fromTheirs).toEqual(['daily_routine']);
  });

  it('reports a conflict only when both changed the same field differently', () => {
    const base = sheet({ feeding: 'A' });
    expect(mergeCareValues(base, sheet({ feeding: 'B' }), sheet({ feeding: 'C' })).conflicts).toEqual(['feeding']);
    expect(mergeCareValues(base, sheet({ feeding: 'B' }), sheet({ feeding: 'B' })).conflicts).toEqual([]);
    expect(mergeCareValues(base, sheet({ feeding: null }), sheet({ feeding: 'C' })).conflicts).toEqual(['feeding']);
  });
});

describe('saveDogCareProfileChecked', () => {
  it('saves normally when nothing changed in between', async () => {
    mockRow = stored({ feeding: 'A' }, 'v1');
    const result = await saveDogCareProfileChecked('d1', sheet({ feeding: 'A2' }), { values: sheet({ feeding: 'A' }), version: 'v1' });
    expect(result.status).toBe('saved');
    expect(mockRow?.feeding).toBe('A2');
    expect(result.status === 'saved' && result.fromOtherDevice).toEqual([]);
    expect(result.status === 'saved' && result.otherChangedAt).toBeNull();
  });

  it('merges different fields changed on another device instead of overwriting them', async () => {
    mockRow = stored({ feeding: 'A', daily_routine: 'R' }, 'v1');
    otherDeviceSaves({ daily_routine: 'R-andere' }, 'v2');
    const result = await saveDogCareProfileChecked('d1', sheet({ feeding: 'A-meine', daily_routine: 'R' }), { values: sheet({ feeding: 'A', daily_routine: 'R' }), version: 'v1' });
    expect(result.status).toBe('saved');
    expect(mockRow).toMatchObject({ feeding: 'A-meine', daily_routine: 'R-andere' });
    expect(result.status === 'saved' && result.fromOtherDevice).toEqual(['daily_routine']);
    // Zeitpunkt der übernommenen fremden Fassung, nicht der eigenen Speicherung.
    expect(result.status === 'saved' && result.otherChangedAt).toBe('v2');
  });

  it('mockWrites nothing and asks when the same field was changed on another device', async () => {
    mockRow = stored({ feeding: 'A', good_to_know: 'G' }, 'v1');
    otherDeviceSaves({ feeding: 'A-andere', good_to_know: 'G-andere' }, 'v2');
    const before = { ...mockRow };
    const result = await saveDogCareProfileChecked('d1', sheet({ feeding: 'A-meine', good_to_know: 'G' }), { values: sheet({ feeding: 'A', good_to_know: 'G' }), version: 'v1' });
    expect(result.status).toBe('conflict');
    expect(mockRow).toEqual(before);
    expect(mockWrites).toHaveLength(0);
    if (result.status !== 'conflict') return;
    expect(result.conflicts).toEqual(['feeding']);
    expect(result.proposal).toMatchObject({ feeding: 'A-meine', good_to_know: 'G-andere' });
    // Person wählt «Andere Fassung»: gespeichert wird gegen den neuen Stand.
    const again = await saveDogCareProfileChecked('d1', { ...result.proposal, feeding: result.current.values.feeding }, result.current);
    expect(again.status).toBe('saved');
    expect(mockRow).toMatchObject({ feeding: 'A-andere', good_to_know: 'G-andere' });
  });

  it('does not report a command-copy update as a change by another device', async () => {
    mockRow = stored({ feeding: 'A' }, 'v1');
    mockRow = { ...mockRow, care_commands: [], updated_at: 'v2' };
    const result = await saveDogCareProfileChecked('d1', sheet({ feeding: 'A2' }), { values: sheet({ feeding: 'A' }), version: 'v1' });
    expect(result.status === 'saved' && result.fromOtherDevice).toEqual([]);
    expect(mockRow?.feeding).toBe('A2');
  });

  it('keeps the cloud command copy when this device has no commands', async () => {
    mockRow = stored({ feeding: 'A' }, 'v1');
    await saveDogCareProfileChecked('d1', sheet({ feeding: 'A2' }), { values: sheet({ feeding: 'A' }), version: 'v1' }, []);
    expect(mockRow?.care_commands).toEqual([{ name: 'Platz', verbal_cue: null, hand_signal: null }]);
  });

  it('creates a new sheet and merges if another device created one first', async () => {
    const created = await saveDogCareProfileChecked('d1', sheet({ feeding: 'Neu' }), { values: sheet(), version: null });
    expect(created.status).toBe('saved');
    expect(mockRow).toMatchObject({ dog_id: 'd1', owner_id: 'owner-1', feeding: 'Neu' });
    mockRow = stored({ emergency_vet: 'Praxis' }, 'v5');
    const second = await saveDogCareProfileChecked('d1', sheet({ feeding: 'Zweites' }), { values: sheet(), version: null });
    expect(second.status).toBe('saved');
    expect(mockRow).toMatchObject({ feeding: 'Zweites', emergency_vet: 'Praxis' });
  });

  it('retries the merge when another device saves again during the retry', async () => {
    mockRow = stored({ feeding: 'A', daily_routine: 'R', good_to_know: 'G' }, 'v1');
    otherDeviceSaves({ daily_routine: 'R2' }, 'v2');
    mockBeforeWrite.push(() => {}, () => otherDeviceSaves({ good_to_know: 'G3' }, 'v3'));
    const result = await saveDogCareProfileChecked('d1', sheet({ feeding: 'A-meine', daily_routine: 'R', good_to_know: 'G' }), { values: sheet({ feeding: 'A', daily_routine: 'R', good_to_know: 'G' }), version: 'v1' });
    expect(result.status).toBe('saved');
    expect(mockRow).toMatchObject({ feeding: 'A-meine', daily_routine: 'R2', good_to_know: 'G3' });
    expect(result.status === 'saved' && result.fromOtherDevice.sort()).toEqual(['daily_routine', 'good_to_know']);
  });

  it('refuses overlong input without writing', async () => {
    mockRow = stored({ feeding: 'A' }, 'v1');
    const result = await saveDogCareProfileChecked('d1', sheet({ feeding: 'x'.repeat(2001) }), { values: sheet({ feeding: 'A' }), version: 'v1' });
    expect(result).toEqual({ status: 'error', error: { message: 'too_long' } });
    expect(mockWrites).toHaveLength(0);
  });
});
