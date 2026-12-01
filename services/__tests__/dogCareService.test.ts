/* eslint-disable import/first */
const mockRpc = jest.fn();
const mockUpsert = jest.fn();
const mockUpdate = jest.fn();
const mockEq = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {
  rpc: (...args: unknown[]) => mockRpc(...args),
  auth: { getUser: async () => ({ data: { user: { id: 'owner-1' } } }) },
  from: () => ({
    upsert: (...args: unknown[]) => mockUpsert(...args),
    update: (...args: unknown[]) => { mockUpdate(...args); const chain = { eq: (...e: unknown[]) => { mockEq(...e); return chain; }, then: (r: (v: unknown) => void) => r({ error: null }) }; return chain; },
  }),
} }));

import { buildCareCommands, loadSharedDogCare, normalizeCareInput, parseSharedDogCare, saveDogCareProfile, syncCareCommands } from '@/services/dogCareService';

const full = {
  dog_id: 'd1', access_until: '2026-12-19T23:00:00Z',
  care: { feeding: '120 g', daily_routine: null, good_to_know: 'zieht bei Velos' },
  commands: [{ name: 'Platz', verbal_cue: 'Platz', hand_signal: 'flach' }],
  emergency: { contact: 'Anna 079', vet: 'Praxis am See', microchip: null },
  allergies: [{ name: 'Huhn', kind: 'allergy', note: null }],
  medications: [{ name: 'Apoquel', dosage: null, dose_amount: 16, dose_unit: 'mg', frequency: 'morgens', note: null }],
};

describe('dog care sharing', () => {
  beforeEach(() => { mockRpc.mockReset(); mockUpsert.mockReset(); mockUpdate.mockReset(); mockEq.mockReset(); });

  it('returns null when no active care or emergency grant exists', () => {
    expect(parseSharedDogCare(null, 'd1')).toBeNull();
  });

  it('parses only the sections the server returned', () => {
    const parsed = parseSharedDogCare(full, 'd1');
    expect(parsed?.care?.feeding).toBe('120 g');
    expect(parsed?.emergency?.vet).toBe('Praxis am See');
    expect(parsed?.allergies?.[0].name).toBe('Huhn');
    expect(parsed?.medications?.[0].dose_amount).toBe(16);
    const emergencyOnly = parseSharedDogCare({ dog_id: 'd1', access_until: null, emergency: full.emergency }, 'd1');
    expect(emergencyOnly?.care).toBeNull();
    expect(emergencyOnly?.commands).toEqual([]);
    expect(emergencyOnly?.allergies).toBeNull();
    expect(emergencyOnly?.medications).toBeNull();
  });

  it('rejects responses for another dog or with malformed rows', () => {
    expect(() => parseSharedDogCare({ ...full, dog_id: 'other' }, 'd1')).toThrow('shared_care_invalid_response');
    expect(() => parseSharedDogCare({ ...full, allergies: [{ name: 'x', kind: 'diagnosis', note: null }] }, 'd1')).toThrow();
    expect(() => parseSharedDogCare({ ...full, access_until: 'kaputt' }, 'd1')).toThrow();
    expect(() => parseSharedDogCare({ ...full, care: 'text' }, 'd1')).toThrow();
  });

  it('calls only the narrow RPC and surfaces errors without fallback reads', async () => {
    mockRpc.mockResolvedValueOnce({ data: full, error: null });
    await expect(loadSharedDogCare('d1')).resolves.toMatchObject({ dogId: 'd1' });
    expect(mockRpc).toHaveBeenCalledWith('get_shared_dog_care', { p_dog_id: 'd1' });
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'missing' } });
    await expect(loadSharedDogCare('d1')).rejects.toThrow('shared_care_unavailable');
  });

  it('stores empty fields as null and keeps text otherwise unchanged', async () => {
    expect(normalizeCareInput({ feeding: '  ', daily_routine: ' Gassi 7:00 ', good_to_know: undefined })).toEqual({ feeding: null, daily_routine: 'Gassi 7:00', good_to_know: null, emergency_contact: null, emergency_vet: null });
    mockUpsert.mockResolvedValueOnce({ error: null });
    await saveDogCareProfile('d1', { feeding: 'a', daily_routine: null, good_to_know: null, emergency_contact: null, emergency_vet: null });
    expect(mockUpsert).toHaveBeenCalledWith(expect.objectContaining({ dog_id: 'd1', owner_id: 'owner-1', feeding: 'a' }), { onConflict: 'dog_id' });
  });

  it('refuses overlong input instead of truncating it', async () => {
    const result = await saveDogCareProfile('d1', { feeding: 'x'.repeat(2001), daily_routine: null, good_to_know: null, emergency_contact: null, emergency_vet: null });
    expect(result.error?.message).toBe('too_long');
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('builds a read-only command copy: favourites first, at most 30, only name and cues', () => {
    const list = [
      { name: 'Sitz', verbalCue: 'Sitz', handSignal: null, isFavorite: false, steps: ['geheim'] },
      { name: '  ', verbalCue: 'leer', isFavorite: true },
      { name: 'Platz', verbalCue: ' Platz ', handSignal: 'flach', isFavorite: true },
    ];
    const copy = buildCareCommands(list);
    expect(copy).toEqual([
      { name: 'Platz', verbal_cue: 'Platz', hand_signal: 'flach' },
      { name: 'Sitz', verbal_cue: 'Sitz', hand_signal: null },
    ]);
    expect(list[0]).toEqual({ name: 'Sitz', verbalCue: 'Sitz', handSignal: null, isFavorite: false, steps: ['geheim'] });
    expect(buildCareCommands(Array.from({ length: 40 }, (_, i) => ({ name: `K${i}` })))).toHaveLength(30);
    expect(buildCareCommands([{ name: 'x'.repeat(500) }])[0].name).toHaveLength(200);
  });

  it('stores the command copy only when commands are passed', async () => {
    const input = { feeding: null, daily_routine: null, good_to_know: null, emergency_contact: null, emergency_vet: null };
    mockUpsert.mockResolvedValue({ error: null });
    await saveDogCareProfile('d1', input);
    expect(mockUpsert.mock.calls[0][0]).not.toHaveProperty('care_commands');
    await saveDogCareProfile('d1', input, [{ name: 'Fuss', verbalCue: 'Fuss' }]);
    expect(mockUpsert.mock.calls[1][0].care_commands).toEqual([{ name: 'Fuss', verbal_cue: 'Fuss', hand_signal: null }]);
  });

  it('never replaces the cloud command copy with an empty list from a device without commands', async () => {
    const input = { feeding: 'Morgens 200 g', daily_routine: null, good_to_know: null, emergency_contact: null, emergency_vet: null };
    mockUpsert.mockResolvedValue({ error: null });
    await saveDogCareProfile('d1', input, []);
    expect(mockUpsert.mock.calls[0][0]).not.toHaveProperty('care_commands');
    expect(mockUpsert.mock.calls[0][0].feeding).toBe('Morgens 200 g');
    // Auch Einträge ohne Namen ergeben keine leere Überschreibung.
    await saveDogCareProfile('d1', input, [{ name: '   ' }]);
    expect(mockUpsert.mock.calls[1][0]).not.toHaveProperty('care_commands');
  });

  it('still clears the copy when the owner deletes the last command on the device', async () => {
    await syncCareCommands('d1', []);
    expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ care_commands: [] }));
  });

  it('syncs only the command copy of the own care profile', async () => {
    await syncCareCommands('d1', [{ name: 'Hier' }]);
    expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ care_commands: [{ name: 'Hier', verbal_cue: null, hand_signal: null }] }));
    expect(Object.keys(mockUpdate.mock.calls[0][0]).sort()).toEqual(['care_commands', 'updated_at']);
    expect(mockEq).toHaveBeenCalledWith('dog_id', 'd1');
    expect(mockEq).toHaveBeenCalledWith('owner_id', 'owner-1');
  });
});
