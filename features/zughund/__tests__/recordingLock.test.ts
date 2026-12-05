import * as fs from 'fs';

// Sperre gegen gleichzeitige Zughund- und Fährten-/Mantrail-Aufzeichnung.
// Beide Richtungen; die Prüfung ist rein lesend und sperrt im Zweifel nicht.

const mockStarted: Record<string, boolean | 'error'> = {};
jest.mock('expo-location', () => ({
  hasStartedLocationUpdatesAsync: async (task: string) => {
    if (mockStarted[task] === 'error') throw new Error('task query');
    return mockStarted[task] === true;
  },
}));
jest.mock('@/features/tracking/native/backgroundLocationTask', () => ({ TRACK_LOCATION_TASK: 'anyvo-faehrte-bg' }));
jest.mock('@/features/tracking/native/searchKeepalive', () => ({ SEARCH_KEEPALIVE_TASK: 'anyvo-absuche-bg' }));
const mockRegistry = { hydrated: true, byDog: {} as Record<string, unknown>, hydrate: jest.fn(async () => { mockRegistry.hydrated = true; }) };
jest.mock('@/features/tracking/store/activeFaehrten', () => ({ useActiveFaehrten: { getState: () => mockRegistry } }));
let mockRecording = false;
jest.mock('@/features/zughund/recorder', () => ({ ZUGHUND_LOCATION_TASK: 'anyvo-zughund-bg', isRecording: () => mockRecording }));
jest.mock('@/features/zughund/i18n', () => ({ ZUGHUND_NS: 'zughund' }));
jest.mock('@/i18n/config', () => ({ __esModule: true, default: { t: (k: string) => k } }));
import { Alert } from 'react-native';
import { activeFaehrteRecording, alertFaehrteBusy, alertZughundBusy, isZughundRunActive } from '../recordingLock';

const entry = (over: Record<string, unknown>) => ({ dogId: 'dog-1', sessionId: 's1', status: 'laying', kind: 'track', updatedAt: 1, ...over });

beforeEach(() => {
  for (const k of Object.keys(mockStarted)) delete mockStarted[k];
  mockRegistry.hydrated = true; mockRegistry.byDog = {}; mockRecording = false;
  jest.clearAllMocks();
  mockAlert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});
let mockAlert: jest.SpyInstance;

describe('Zughund-Start: läuft eine Fährte oder ein Mantrail?', () => {
  it('Fährte wird gelegt → gesperrt, Weg zur Aufzeichnung', async () => {
    mockRegistry.byDog = { 'dog-1': entry({ status: 'laying' }) };
    expect(await activeFaehrteRecording()).toEqual({ kind: 'faehrte', target: '/track/legen?dogId=dog-1&id=s1' });
  });
  it('Mantrail-Absuche läuft → gesperrt als Mantrail', async () => {
    mockRegistry.byDog = { 'dog-1': entry({ status: 'searching', kind: 'mantrail' }) };
    expect(await activeFaehrteRecording()).toEqual({ kind: 'mantrail', target: '/mantrail/run?dogId=dog-1&id=s1' });
  });
  it('nur Liegezeit (keine Aufzeichnung) → frei', async () => {
    mockRegistry.byDog = { 'dog-1': entry({ status: 'resting' }) };
    expect(await activeFaehrteRecording()).toBeNull();
  });
  it('Registry noch nicht geladen → wird gelesen (hydrate), nichts geschrieben', async () => {
    mockRegistry.hydrated = false;
    mockRegistry.byDog = { 'dog-1': entry({ status: 'searching' }) };
    expect(await activeFaehrteRecording()).toEqual({ kind: 'faehrte', target: '/track/run?dogId=dog-1&id=s1' });
    expect(mockRegistry.hydrate).toHaveBeenCalledTimes(1);
  });
  it('nur der Fährten- oder Absuche-Standort-Task läuft → gesperrt ohne Ziel', async () => {
    mockStarted['anyvo-faehrte-bg'] = true;
    expect(await activeFaehrteRecording()).toEqual({ kind: 'faehrte', target: null });
    delete mockStarted['anyvo-faehrte-bg'];
    mockStarted['anyvo-absuche-bg'] = true;
    expect(await activeFaehrteRecording()).toEqual({ kind: 'faehrte', target: null });
  });
  it('Abfrage schlägt fehl → nicht sperren', async () => {
    mockStarted['anyvo-faehrte-bg'] = 'error';
    mockStarted['anyvo-absuche-bg'] = 'error';
    expect(await activeFaehrteRecording()).toBeNull();
  });
  it('Hinweis bietet den Weg zur laufenden Aufzeichnung an', () => {
    const push = jest.fn();
    alertFaehrteBusy({ kind: 'mantrail', target: '/mantrail/run?dogId=dog-1&id=s1' }, { push });
    const [title, body, buttons] = mockAlert.mock.calls[0] as [string, string, { onPress?: () => void }[]];
    expect([title, body]).toEqual(['lock.faehrteTitle', 'lock.mantrailBody']);
    buttons[1].onPress?.();
    expect(push).toHaveBeenCalledWith('/mantrail/run?dogId=dog-1&id=s1');
  });
});

describe('Fährten-/Mantrail-Start: läuft ein Zughund-Lauf?', () => {
  it('Lauf zeichnet in dieser App auf → gesperrt', async () => {
    mockRecording = true;
    expect(await isZughundRunActive()).toBe(true);
  });
  it('nur der Zughund-Hintergrund-Task läuft (z. B. nach Neustart) → gesperrt', async () => {
    mockStarted['anyvo-zughund-bg'] = true;
    expect(await isZughundRunActive()).toBe(true);
  });
  it('kein Lauf bzw. Abfrage schlägt fehl → frei', async () => {
    expect(await isZughundRunActive()).toBe(false);
    mockStarted['anyvo-zughund-bg'] = 'error';
    expect(await isZughundRunActive()).toBe(false);
  });
  it('Hinweis führt zum Zughund-Lauf', () => {
    const push = jest.fn();
    alertZughundBusy({ push });
    const [title, body, buttons] = mockAlert.mock.calls[0] as [string, string, { onPress?: () => void }[]];
    expect([title, body]).toEqual(['lock.zughundTitle', 'lock.zughundBody']);
    buttons[1].onPress?.();
    expect(push).toHaveBeenCalledWith('/zughund');
  });
});

describe('Einbau in die Fährten-/Mantrail-Bildschirme (nur Neustarts, rein lesend)', () => {
  const read = (p: string) => fs.readFileSync(p, 'utf8');
  it('Fährte legen: nur ohne Fortsetzung gesperrt, vor dem Kontingent-Claim', () => {
    const src = read('app/track/legen.tsx');
    const gate = src.indexOf('if (!resumed && await isZughundRunActive()) {');
    expect(gate).toBeGreaterThan(0);
    expect(gate).toBeLessThan(src.indexOf("claimNewbieQuota('track'"));
  });
  it('Mantrail legen: nur ohne Fortsetzung gesperrt, vor dem Kontingent-Claim', () => {
    const src = read('app/mantrail/legen.tsx');
    const gate = src.indexOf('if (!resumed && await isZughundRunActive())');
    expect(gate).toBeGreaterThan(0);
    expect(gate).toBeLessThan(src.indexOf('if (!resumed && !(await claimQuota()))'));
  });
  it('Fährten-Absuche: Übergang aus der Liegezeit wird gesperrt', () => {
    expect(read('app/track/liegen.tsx')).toContain('if (await isZughundRunActive()) { alertZughundBusy(router); return; }');
  });
  it('Mantrail-Absuche: nur ohne Fortsetzung gesperrt', () => {
    const src = read('app/mantrail/run.tsx');
    expect(src).toContain('if (!resume) {');
    expect(src).toContain('if (busy) { alertZughundBusy(router); return; }');
  });
});
