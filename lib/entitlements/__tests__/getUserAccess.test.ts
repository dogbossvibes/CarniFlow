import { getPlanSubscription } from '@/services/subscriptionService';
import { getActiveEntitlements } from '@/services/entitlementService';
import { getMyClubStatus } from '@/features/subscription/clubPlan';
import { getUserAccess } from '../getUserAccess';

jest.mock('@/services/subscriptionService', () => ({ getPlanSubscription: jest.fn() }));
jest.mock('@/services/entitlementService', () => ({ getActiveEntitlements: jest.fn() }));

jest.mock('@/features/subscription/clubPlan', () => ({ getMyClubStatus: jest.fn() }));
const mockTesterRow = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => mockTesterRow() }) }) }) },
}));

const club = getMyClubStatus as jest.Mock;
const sub = getPlanSubscription as jest.Mock;
const grants = getActiveEntitlements as jest.Mock;
const active = { id: 'a', userId: 'one', entitlement: 'active_lifetime', grantedAt: '2026-01-01T00:00:00Z', expiresAt: null, revokedAt: null };
beforeEach(() => { sub.mockReset().mockResolvedValue(null); grants.mockReset().mockResolvedValue([]);
  club.mockReset().mockResolvedValue({ clubRights: false, clubPlus: false });
  mockTesterRow.mockReset().mockResolvedValue({ data: null });
});

it('identifiziert lebenslang ACTIVE getrennt von Lifetime-TRAINER', async () => {
  sub.mockResolvedValue({ plan: 'active', status: 'expired' });
  grants.mockResolvedValue([active]);
  expect(await getUserAccess('one')).toEqual({ hasActiveAccess: true, hasTrainerAccess: false, source: 'admin', planType: 'active_lifetime', isLifetime: true, expiresAt: null });
  expect(grants).toHaveBeenCalledWith('one');
});

it('Store-Expiration/Refresh löscht den Grant nicht und Widerruf sperrt wieder', async () => {
  grants.mockResolvedValue([active]);
  expect((await getUserAccess('one')).hasActiveAccess).toBe(true);
  sub.mockResolvedValue({ plan: 'active', status: 'expired' });
  expect((await getUserAccess('one')).hasActiveAccess).toBe(true);
  grants.mockResolvedValue([{ ...active, revokedAt: '2026-01-02T00:00:00Z' }]);
  expect(await getUserAccess('one')).toMatchObject({ hasActiveAccess: false, hasTrainerAccess: false, isLifetime: false });
});

it('bewahrt echte TRAINER-Käufe und priorisiert bestehendes Voll-Lifetime', async () => {
  sub.mockResolvedValue({ plan: 'trainer', status: 'active' });
  grants.mockResolvedValue([active]);
  expect(await getUserAccess('one')).toMatchObject({ hasTrainerAccess: true, planType: 'active_lifetime' });
  grants.mockResolvedValue([active, { ...active, id: 'b', entitlement: 'lifetime' }]);
  expect(await getUserAccess('one')).toMatchObject({ hasTrainerAccess: true, planType: 'lifetime' });
});

it('NEWBIE und Accountwechsel bekommen kein manuelles ACTIVE-Recht', async () => {
  sub.mockResolvedValue({ plan: 'newbie', status: 'active' });
  expect((await getUserAccess('two')).hasActiveAccess).toBe(false);
  expect(grants).toHaveBeenCalledWith('two');
});

it.each([
  [{ store: 'app_store', provider: 'app_store' }, 'apple'],
  [{ store: 'play_store', provider: 'play_store' }, 'google'],
  [{ store: null, provider: 'play_store' }, 'google'],
  [{ store: 'stripe', provider: null }, 'none'],
  [{}, 'none'],
])('leitet die Quelle aus dem Store ab: %j → %s', async (row, source) => {
  sub.mockResolvedValue({ plan: 'active', status: 'active', ...row });
  expect(await getUserAccess('one')).toMatchObject({ hasActiveAccess: true, source, planType: 'active' });
});

it('NEWBIE ist kein Store-Abo, auch wenn die Zeile app_store trägt', async () => {
  sub.mockResolvedValue({ plan: 'newbie', status: 'active', store: 'app_store', provider: 'app_store' });
  expect(await getUserAccess('one')).toMatchObject({ hasActiveAccess: false, source: 'none', planType: 'newbie' });
});

it('interner Tester hat vollen Zugang ohne Kauf', async () => {
  mockTesterRow.mockResolvedValue({ data: { is_internal_tester: true, tester_level: 'qa' } });
  expect(await getUserAccess('one')).toMatchObject({ hasActiveAccess: true, hasTrainerAccess: true, source: 'tester', isLifetime: false });
});

it('Verein Plus gibt Active, ein gewöhnlicher Vereinsplatz nicht', async () => {
  club.mockResolvedValue({ clubRights: true, clubPlus: true });
  expect(await getUserAccess('one')).toMatchObject({ hasActiveAccess: true, hasTrainerAccess: false, source: 'club' });
  club.mockResolvedValue({ clubRights: true, clubPlus: false });
  expect(await getUserAccess('one')).toMatchObject({ hasActiveAccess: false, hasTrainerAccess: false, source: 'none' });
});

it('ein eigenes Abo bleibt die Quelle, auch mit Verein Plus oder als Tester', async () => {
  club.mockResolvedValue({ clubRights: true, clubPlus: true });
  mockTesterRow.mockResolvedValue({ data: { is_internal_tester: true } });
  sub.mockResolvedValue({ plan: 'trainer', status: 'active', store: 'play_store' });
  expect(await getUserAccess('one')).toMatchObject({ source: 'google', planType: 'trainer' });
});
