import { codeTimerDelay, MAX_TIMER_MS, parseStoredInviteCode } from '../groupInviteCode';
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const code = { groupId: 'g1', code: 'ABCDEF012345', expiresAtMs: 2_000, maxUses: 60 };

describe('gemerkter Einladungscode (Vereinslink)', () => {
  it('gibt den eigenen, noch gültigen Code zurück', () => {
    expect(parseStoredInviteCode(JSON.stringify(code), 'g1', 1_000)).toEqual(code);
  });
  it('verwirft abgelaufene, fremde Gruppen und kaputte Einträge', () => {
    expect(parseStoredInviteCode(JSON.stringify(code), 'g1', 2_000)).toBeNull();
    expect(parseStoredInviteCode(JSON.stringify(code), 'g2', 1_000)).toBeNull();
    expect(parseStoredInviteCode(JSON.stringify({ ...code, code: 'xyz' }), 'g1', 1_000)).toBeNull();
    expect(parseStoredInviteCode('{kaputt', 'g1', 1_000)).toBeNull();
    expect(parseStoredInviteCode(null, 'g1', 1_000)).toBeNull();
  });
  it('Timer läuft bei 30 Tagen nicht über (setTimeout-Grenze)', () => {
    const thirtyDays = 30 * 24 * 3600_000;
    expect(codeTimerDelay(thirtyDays, 0)).toBe(MAX_TIMER_MS);
    expect(MAX_TIMER_MS).toBeLessThan(2 ** 31);
    expect(codeTimerDelay(500, 1_000)).toBe(0);
  });
});
