// Spaziergang wieder ansehen (17.12.): Vorschau, Tempo, «keine Strecke», Laden, beendete Aufnahme.

const mockGetById = jest.fn();
const mockMaybeSingle = jest.fn();
const mockEqCalls: [string, unknown][] = [];
const mockQuery: { select: () => unknown; eq: (k: string, v: unknown) => unknown; maybeSingle: () => unknown } = {
  select: jest.fn(() => mockQuery),
  eq: jest.fn((k: string, v: unknown) => { mockEqCalls.push([k, v]); return mockQuery; }),
  maybeSingle: () => mockMaybeSingle(),
};
jest.mock('@/lib/supabase', () => ({ supabase: { from: jest.fn(() => mockQuery) } }));
jest.mock('@/lib/localDb/client', () => ({ getLocalDb: jest.fn() }));
jest.mock('@/features/training/repositories/localTrainingRepository', () => ({ getLocalTrainingSessionById: (id: string) => mockGetById(id) }));
jest.mock('@/features/sync/repositories/syncQueueRepository', () => ({}));

import { formatWalkPace, missingRouteReason, type RouteTuple } from '../model';
import { thinRoute } from '../thumb';
import { loadWalkDetail, PREVIEW_POINTS, summarizeLocalWalk, summarizeRemoteWalk } from '../repository';
import { applyFixes, parseActiveWalk, type ActiveWalk } from '../recorder';
import { gassiResources } from '../i18n';

const seg = (n: number, t0 = 0): RouteTuple[] => Array.from({ length: n }, (_, i) => [47.37 + i * 1e-5, 8.54, t0 + i * 3]);
const gassi = (extra: Record<string, unknown> = {}) => ({ version: 1, dogIds: ['a'], distanceM: 3400, durationS: 3720, routeMode: 'full', route: [seg(5)], marks: [], homeCut: false, note: 'See', ...extra });

beforeEach(() => { mockGetById.mockReset(); mockMaybeSingle.mockReset(); mockEqCalls.length = 0; });

describe('Gassi: Route für die Listenvorschau ausdünnen', () => {
  it('lässt kurze Routen ganz, kürzt lange auf höchstens ~max Punkte mit Anfang und Ende', () => {
    expect(thinRoute([seg(5)], 60)).toEqual([seg(5)]);
    const long = [seg(1000), seg(400, 5000)];
    const out = thinRoute(long, 60);
    const total = out.reduce((n, s) => n + s.length, 0);
    expect(total).toBeLessThanOrEqual(64);
    expect(out[0][0]).toEqual(long[0][0]);
    expect(out[0][out[0].length - 1]).toEqual(long[0][999]);
    expect(out[1][out[1].length - 1]).toEqual(long[1][399]);
    expect(out.every(s => s.length >= 2)).toBe(true);
  });
  it('lässt Einzelpunkte weg und ändert die Eingabe nicht', () => {
    const input = [seg(1), seg(3)];
    const copy = JSON.parse(JSON.stringify(input));
    expect(thinRoute(input, 60)).toEqual([seg(3)]);
    expect(input).toEqual(copy);
  });
});

describe('Gassi: Tempo und «keine Strecke»', () => {
  it('Tempo in min/km, unsinnige Werte ergeben null', () => {
    expect(formatWalkPace(3400, 3720)).toBe('18:14');
    expect(formatWalkPace(1000, 600)).toBe('10:00');
    expect(formatWalkPace(50, 600)).toBeNull();
    expect(formatWalkPace(2000, 0)).toBeNull();
    expect(formatWalkPace(100, 99 * 3600)).toBeNull();
  });
  it('nennt den Grund, warum die Karte fehlt', () => {
    expect(missingRouteReason({ routeMode: 'full', route: [seg(3)], homeCut: false })).toBeNull();
    expect(missingRouteReason({ routeMode: 'none', route: [], homeCut: false })).toBe('none');
    expect(missingRouteReason({ routeMode: 'noHome', route: [], homeCut: true })).toBe('home');
    expect(missingRouteReason({ routeMode: 'full', route: [seg(1)], homeCut: false })).toBe('other');
  });
});

describe('Gassi: Liste kennt Route und Vorschau', () => {
  const row = (g: unknown) => ({ local_id: 'l1', dog_id: 'a', started_at: '2026-12-16T07:12:00Z', created_at: null, payload_json: JSON.stringify({ gassi: g }), type: 'gassi', deleted_at: null });
  it('lokal: Vorschau nur mit Route, routeMode immer', () => {
    const withRoute = summarizeLocalWalk(row(gassi({ route: [seg(200)] })));
    expect(withRoute?.routeMode).toBe('full');
    expect(withRoute?.preview?.flat().length).toBeLessThanOrEqual(PREVIEW_POINTS + 2);
    const none = summarizeLocalWalk(row(gassi({ routeMode: 'none', route: [] })));
    expect(none?.routeMode).toBe('none');
    expect(none?.preview).toBeUndefined();
  });
  it('Server: routeMode aus der schlanken Abfrage, Unsinn wird ignoriert', () => {
    expect(summarizeRemoteWalk({ id: 'r', type: 'gassi', route_mode: 'noHome' })?.routeMode).toBe('noHome');
    expect(summarizeRemoteWalk({ id: 'r', type: 'gassi', route_mode: 'x' })?.routeMode).toBeUndefined();
  });
});

describe('Gassi: Spaziergang laden (nur lesend, nur eigene)', () => {
  const local = (over: Record<string, unknown> = {}) => ({
    local_id: 'w1', user_id: 'u1', type: 'gassi', deleted_at: null, started_at: '2026-12-16T07:12:00Z', ended_at: '2026-12-16T08:14:00Z', created_at: null,
    payload_json: JSON.stringify({ gassi: gassi() }), ...over,
  });
  it('lokal gefunden: mit Route, Start und Ende', async () => {
    mockGetById.mockResolvedValue(local());
    const d = await loadWalkDetail('u1', 'w1');
    expect(d).toMatchObject({ id: 'w1', source: 'local', startedAt: '2026-12-16T07:12:00Z', endedAt: '2026-12-16T08:14:00Z' });
    expect(d?.data.route[0]).toHaveLength(5);
    expect(mockMaybeSingle).not.toHaveBeenCalled();
  });
  it('lokal gelöscht: nichts, auch nicht vom Server', async () => {
    mockGetById.mockResolvedValue(local({ deleted_at: '2026-12-16' }));
    expect(await loadWalkDetail('u1', 'w1')).toBeNull();
    expect(mockMaybeSingle).not.toHaveBeenCalled();
  });
  it('nicht lokal: aus dem Konto, nur eigene Gassi-Zeile', async () => {
    mockGetById.mockResolvedValue(null);
    mockMaybeSingle.mockResolvedValue({ data: { id: 'w1', owner_id: 'u1', type: 'gassi', started_at: '2026-12-16T07:12:00Z', ended_at: null, gassi: gassi() }, error: null });
    const d = await loadWalkDetail('u1', 'w1');
    expect(d?.source).toBe('remote');
    expect(mockEqCalls).toEqual(expect.arrayContaining([['id', 'w1'], ['owner_id', 'u1'], ['type', 'gassi']]));
  });
  it('fremde lokale Zeile oder andere Sitzung wird nicht gezeigt', async () => {
    mockGetById.mockResolvedValue(local({ type: 'track' }));
    mockMaybeSingle.mockResolvedValue({ data: null, error: null });
    expect(await loadWalkDetail('u1', 'w1')).toBeNull();
    mockMaybeSingle.mockResolvedValue({ data: null, error: { message: 'x' } });
    expect(await loadWalkDetail('u1', 'w1')).toBeNull();
    mockMaybeSingle.mockRejectedValue(new Error('offline'));
    expect(await loadWalkDetail('u1', 'w1')).toBeNull();
  });
});

describe('Gassi: beendete, noch nicht gespeicherte Aufnahme', () => {
  const base: ActiveWalk = {
    version: 1, walkId: 'w1', userId: 'u1', dogIds: ['a'], routeMode: 'noHome', tempC: null, startedAt: 1_000_000,
    points: [], marks: [], pausedAt: null, pausedMs: 0, lastAccuracy: null, jumpCandidates: [],
  };
  const fix = (north: number, sec: number) => ({ lat: 47.37 + north / 111_320, lng: 8.54, t: 1_000_000 + sec * 1000, accuracy: 6 });
  it('merkt sich die Endzeit; ältere Puffer ohne Endzeit laufen weiter', () => {
    expect(parseActiveWalk(JSON.parse(JSON.stringify({ ...base, endedAt: 1_500_000 })))?.endedAt).toBe(1_500_000);
    expect(parseActiveWalk(JSON.parse(JSON.stringify(base)))?.endedAt).toBeNull();
    expect(parseActiveWalk(JSON.parse(JSON.stringify({ ...base, endedAt: 5 })))?.endedAt).toBeNull();
  });
  it('nimmt nach dem Beenden keine Punkte mehr an (späte Hintergrund-Meldung)', () => {
    const live = applyFixes(base, [fix(0, 1), fix(4, 4)]);
    const ended = applyFixes({ ...live, endedAt: 1_000_000 + 5000 }, [fix(8, 7)]);
    expect(ended.points).toHaveLength(2);
  });
});

describe('Gassi: neue Texte in allen Sprachen', () => {
  const keys = ['walkTitle', 'openWalkHint', 'pace', 'paceUnit', 'dogsLabel', 'plannedLabel', 'noteLabel', 'noRouteTitle', 'noRouteNone', 'noRouteHome', 'noRouteOther', 'changeSetting', 'homeHidden', 'deleteWalk', 'walkNotFound', 'leaveEndTitle', 'leaveEndBody'] as const;
  it.each(Object.entries(gassiResources))('%s', (_lang, dict) => {
    for (const k of keys) expect((dict as Record<string, string>)[k]?.trim()).toBeTruthy();
    expect(dict.noRouteNone).toContain('{setting}');
  });
});
