/* eslint-disable import/first */
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/services/connectionService', () => ({ listConnections: jest.fn() }));

import { groupExpiredShares, groupMyShares } from '@/services/myShares';

const now = new Date('2026-12-03T12:00:00Z');
const row = (over: Record<string, unknown>) => ({ id: 'g', dog_id: 'd1', grantee_user_id: 'u1', role_preset: 'caregiver', starts_at: '2026-12-01T00:00:00Z', expires_at: null, revoked_at: null, dogs: { name: 'Malu' }, ...over }) as never;

describe('my shares overview', () => {
  it('lists only active and upcoming grants, grouped per dog', () => {
    const dogs = groupMyShares([
      row({ id: 'a', expires_at: '2026-12-19T00:00:00Z' }),
      row({ id: 'b', grantee_user_id: 'u2', role_preset: 'vet' }),
      row({ id: 'expired', expires_at: '2026-12-02T00:00:00Z' }),
      row({ id: 'revoked', revoked_at: '2026-12-02T00:00:00Z' }),
      row({ id: 'future', dog_id: 'd2', dogs: { name: 'Yam' }, starts_at: '2026-12-10T00:00:00Z' }),
    ], new Map([['u1', 'Sandra'], ['u2', null]]), now);
    expect(dogs.map(d => d.dogName)).toEqual(['Malu', 'Yam']);
    expect(dogs[0].grants.map(g => g.id)).toEqual(['a', 'b']);
    expect(dogs[0].grants[0].personName).toBe('Sandra');
    expect(dogs[0].grants[1].personName).toBeNull();
    expect(dogs[1].grants[0].status).toBe('future');
  });

  it('lists expired grants and cards of the last 30 days, newest first, never revoked ones', () => {
    const expired = groupExpiredShares([
      row({ id: 'old', expires_at: '2026-10-01T00:00:00Z' }),
      row({ id: 'recent', expires_at: '2026-12-02T00:00:00Z' }),
      row({ id: 'revoked', expires_at: '2026-12-02T00:00:00Z', revoked_at: '2026-12-01T00:00:00Z' }),
      row({ id: 'running', expires_at: '2026-12-19T00:00:00Z' }),
    ], new Map([['u1', 'Sandra']]), now, [
      { dog_id: 'd2', expires_at: '2026-12-03T08:00:00Z', revoked_at: null, dogs: { name: 'Yam' } },
      { dog_id: 'd3', expires_at: null, revoked_at: null, dogs: { name: 'Lumo' } },
    ]);
    expect(expired.map(e => [e.kind, e.dogName])).toEqual([['card', 'Yam'], ['grant', 'Malu']]);
    expect(expired[1].personName).toBe('Sandra');
  });

  it('returns nothing when no grant is running', () => {
    expect(groupMyShares([row({ revoked_at: '2026-12-02T00:00:00Z' })], new Map(), now)).toEqual([]);
  });
});

describe('currentCare (Betreuung im Hundeprofil)', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { currentCare } = require('@/services/myShares') as typeof import('@/services/myShares');
  const grant = (over: Record<string, unknown>) => ({ id: 'g', personName: 'Lisa', role: 'caregiver', startsAt: '', expiresAt: null, status: 'active', ...over }) as never;
  it('prefers a running care over a planned one and ignores other roles', () => {
    const dog = { dogId: 'd', dogName: 'Malu', grants: [grant({ id: 'vet', role: 'vet' }), grant({ id: 'later', status: 'future' }), grant({ id: 'now' })] };
    expect(currentCare(dog)?.id).toBe('now');
    expect(currentCare({ ...dog, grants: [grant({ id: 'later', status: 'future' })] })?.id).toBe('later');
    expect(currentCare({ ...dog, grants: [grant({ role: 'trainer' })] })).toBeNull();
    expect(currentCare(undefined)).toBeNull();
  });
});
