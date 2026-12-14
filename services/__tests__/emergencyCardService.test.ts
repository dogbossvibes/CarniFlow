/* eslint-disable import/first */
const mockInsert = jest.fn(); const mockUpdate = jest.fn(); const mockStore = new Map<string, string>();
jest.mock('@/lib/supabase', () => ({ supabase: {
  auth: { getUser: async () => ({ data: { user: { id: 'owner' } } }) },
  from: () => ({
    insert: (row: unknown) => { mockInsert(row); return { select: () => ({ single: async () => ({ data: { id: 'card-1', dog_id: 'd', expires_at: null, revoked_at: null, last_opened_at: null, created_at: 'x' }, error: null }) }) }; },
    update: (row: unknown) => ({ eq: async (...args: unknown[]) => { mockUpdate(row, ...args); return { error: null }; } }),
  }),
} }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  setItem: async (k: string, v: string) => { mockStore.set(k, v); }, getItem: async (k: string) => mockStore.get(k) ?? null, removeItem: async (k: string) => { mockStore.delete(k); },
}));
jest.mock('expo-crypto', () => {
  const { createHash, randomBytes } = jest.requireActual('crypto');
  return { CryptoDigestAlgorithm: { SHA256: 'SHA256' }, getRandomBytes: (n: number) => new Uint8Array(randomBytes(n)),
    digestStringAsync: async (_a: string, value: string) => createHash('sha256').update(value).digest('hex') };
});

import { createHash } from 'crypto';
import { emergencyCardGaps, createEmergencyCard, emergencyCardLink, getStoredEmergencyToken, isEmergencyCardActive, newEmergencyToken, revokeEmergencyCard, DEFAULT_EMERGENCY_FIELDS } from '@/services/emergencyCardService';

describe('emergency card', () => {
  beforeEach(() => { mockInsert.mockReset(); mockUpdate.mockReset(); mockStore.clear(); });

  it('creates long url-safe random tokens', () => {
    const a = newEmergencyToken(); const b = newEmergencyToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(a).not.toBe(b);
  });

  it('sends only the SHA-256 hash to the server and keeps the token on the device', async () => {
    const result = await createEmergencyCard('d', DEFAULT_EMERGENCY_FIELDS, '2026-12-19T22:59:00.000Z');
    const row = mockInsert.mock.calls[0][0];
    expect(row.token_hash).toBe(createHash('sha256').update(result.token!).digest('hex'));
    expect(JSON.stringify(row)).not.toContain(result.token!);
    expect(row).toMatchObject({ dog_id: 'd', owner_id: 'owner', show_microchip: false, expires_at: '2026-12-19T22:59:00.000Z' });
    await expect(getStoredEmergencyToken('card-1')).resolves.toBe(result.token);
    expect(emergencyCardLink(result.token!)).toBe(`https://www.anyvo.app/notfall#${result.token}`);
  });

  it('revokes and forgets the local token', async () => {
    await createEmergencyCard('d', DEFAULT_EMERGENCY_FIELDS, null);
    await revokeEmergencyCard('card-1');
    expect(mockUpdate.mock.calls[0][0]).toHaveProperty('revoked_at');
    await expect(getStoredEmergencyToken('card-1')).resolves.toBeNull();
  });

  it('treats revoked and expired cards as inactive', () => {
    const now = Date.parse('2026-12-03T12:00:00Z');
    expect(isEmergencyCardActive({ revoked_at: null, expires_at: null }, now)).toBe(true);
    expect(isEmergencyCardActive({ revoked_at: null, expires_at: '2026-12-02T00:00:00Z' }, now)).toBe(false);
    expect(isEmergencyCardActive({ revoked_at: '2026-12-01T00:00:00Z', expires_at: null }, now)).toBe(false);
  });
});

describe('empty field hints follow the public card rules', () => {
  const full = {
    dog: { vet: 'Praxis', microchip_number: '756', weight_kg: 30 },
    care: { emergency_vet: 'Tierspital', emergency_contact: 'Anna' },
    hasAllergies: true, hasWeightEntry: true, activeMedications: [{ dosage: null, dose_amount: 16 }],
  };

  it('reports nothing when everything is there', () => {
    expect(emergencyCardGaps(full)).toEqual({});
  });

  it('reports every empty field', () => {
    expect(emergencyCardGaps({ dog: {}, care: null, hasAllergies: false, hasWeightEntry: false, activeMedications: [] })).toEqual({
      show_weight: { kind: 'empty' }, show_allergies: { kind: 'empty' }, show_medications: { kind: 'empty' },
      show_vet: { kind: 'empty' }, show_contact: { kind: 'empty' }, show_microchip: { kind: 'empty' },
    });
  });

  it('uses the vet and weight from the dog profile as fallback, like the card', () => {
    const gaps = emergencyCardGaps({ ...full, care: { emergency_vet: '  ', emergency_contact: 'Anna' }, hasWeightEntry: false });
    expect(gaps).toEqual({});
  });

  it('counts active medications without a dose', () => {
    const gaps = emergencyCardGaps({ ...full, activeMedications: [{ dosage: '1 Tablette', dose_amount: null }, { dosage: '', dose_amount: null }, { dosage: null, dose_amount: null }] });
    expect(gaps.show_medications).toEqual({ kind: 'missingDose', count: 2 });
  });

  it('new cards show the weight', () => {
    expect(DEFAULT_EMERGENCY_FIELDS.show_weight).toBe(true);
  });
});

describe('missing mode', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const service = require('@/services/emergencyCardService') as typeof import('@/services/emergencyCardService');
  beforeEach(() => { mockUpdate.mockReset(); });

  it('is only active between start and end', () => {
    const now = Date.parse('2026-12-14T12:00:00Z');
    expect(service.isLostActive(null, now)).toBe(false);
    expect(service.isLostActive({ lost_since: null, lost_until: null }, now)).toBe(false);
    expect(service.isLostActive({ lost_since: '2026-12-14T10:00:00Z', lost_until: '2026-12-28T10:00:00Z' }, now)).toBe(true);
    expect(service.isLostActive({ lost_since: '2026-12-01T10:00:00Z', lost_until: '2026-12-14T11:59:00Z' }, now)).toBe(false);
  });

  it('trims input, turns empty fields into null and respects the database limits', () => {
    expect(service.cleanLostDetails({ phone: '  079 1  ', area: '', note: 'x'.repeat(250) })).toEqual({ lost_phone: '079 1', lost_area: null, lost_note: 'x'.repeat(200) });
  });

  it('finds a phone number in the free-text emergency contact', () => {
    expect(service.phoneFromContact('Sandra, +41 79 123 45 67 (abends)')).toBe('+41 79 123 45 67');
    expect(service.phoneFromContact('Nachbarin Anna')).toBe('');
    expect(service.phoneFromContact(null)).toBe('');
  });

  it('switches on for 14 days and off without deleting the details', async () => {
    const before = Date.now();
    const started = await service.startLostMode('c1', { phone: '079', area: 'Wald', note: '' });
    const patch = mockUpdate.mock.calls[0][0];
    expect(patch).toMatchObject({ lost_phone: '079', lost_area: 'Wald', lost_note: null });
    expect(Date.parse(patch.lost_until) - Date.parse(patch.lost_since)).toBe(14 * 86_400_000);
    expect(Date.parse(patch.lost_since)).toBeGreaterThanOrEqual(before);
    expect(started.data).toEqual(patch);
    await service.endLostMode('c1');
    // Beginn und Ende leer: sofort aus, unabhängig von der Geräteuhr; Angaben bleiben.
    expect(mockUpdate.mock.calls[1][0]).toEqual({ lost_since: null, lost_until: null });
  });

  it('keeps start and end when moving the missing mode to a new card', async () => {
    await service.startLostMode('new', { phone: '', area: '', note: '' }, { lost_since: '2026-12-14T10:00:00.000Z', lost_until: '2026-12-28T10:00:00.000Z' });
    expect(mockUpdate.mock.calls[0][0]).toMatchObject({ lost_since: '2026-12-14T10:00:00.000Z', lost_until: '2026-12-28T10:00:00.000Z' });
    expect(mockUpdate.mock.calls[0][2]).toBe('new');
  });
});
