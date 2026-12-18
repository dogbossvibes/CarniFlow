import * as access from '@/lib/diagnosticsAccessState';
import { assertSupportPrivacy } from '../supportDiagnostics';
import {
  activeBackgroundLaySessionId, beginBackgroundLayDiagnostics, compactBackgroundLayDiagnostics, endBackgroundLayDiagnostics,
  flushBackgroundLayDiagnostics, loadBackgroundLayDiagnostics, recordActiveBackgroundLayEvent, recordBackgroundLayEvent,
} from '../backgroundLayDiagnostics';

const mockData = new Map<string, string>();
let mockId = 0;
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: (key: string) => Promise.resolve(mockData.get(key) ?? null),
  setItem: (key: string, value: string) => { mockData.set(key, value); return Promise.resolve(); },
  removeItem: (key: string) => { mockData.delete(key); return Promise.resolve(); },
  getAllKeys: () => Promise.resolve([...mockData.keys()]),
  multiGet: (keys: string[]) => Promise.resolve(keys.map(key => [key, mockData.get(key) ?? null])),
  multiRemove: (keys: string[]) => { for (const key of keys) mockData.delete(key); return Promise.resolve(); },
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => `event-${++mockId}` }));

beforeEach(() => { mockData.clear(); mockId = 0; });

it('keeps concurrent event writes independent and aggregates counts by exact session', async () => {
  await beginBackgroundLayDiagnostics('session-a');
  await Promise.all(Array.from({ length: 20 }, () => recordBackgroundLayEvent('session-a', 'onFixReceived')));
  await recordBackgroundLayEvent('session-a', 'onFixRejected', 1, 'accuracy');
  await recordBackgroundLayEvent('session-b', 'onFixAccepted');
  const a = await loadBackgroundLayDiagnostics('session-a');
  expect(a?.counts.onFixReceived).toBe(20);
  expect(a?.counts.onFixAccepted).toBe(0);
  expect(a?.rejectReasons).toEqual({ accuracy: 1 });
  expect(await loadBackgroundLayDiagnostics('session-b')).toBeNull();
});

it('attributes headless events through the explicit active context, never a latest-session lookup', async () => {
  expect(await activeBackgroundLaySessionId()).toBeNull();
  await recordActiveBackgroundLayEvent('taskCallback');
  await beginBackgroundLayDiagnostics('session-a');
  await recordActiveBackgroundLayEvent('taskCallback');
  await endBackgroundLayDiagnostics('other-session');
  expect(await activeBackgroundLaySessionId()).toBe('session-a');
  await endBackgroundLayDiagnostics('session-a');
  await recordActiveBackgroundLayEvent('taskCallback');
  expect((await loadBackgroundLayDiagnostics('session-a'))?.counts.taskCallback).toBe(1);
});

it('exports relative times and reason codes without coordinates, IDs, or absolute dates', async () => {
  await beginBackgroundLayDiagnostics('session-a');
  await recordBackgroundLayEvent('session-a', 'taskStartFailure', 1, 'E_DENIED');
  await recordBackgroundLayEvent('session-a', 'backgroundPermission', 1, 'denied');
  const d = await loadBackgroundLayDiagnostics('session-a');
  expect(d?.taskStartFailureReason).toBe('E_DENIED');
  expect(d?.backgroundPermissionState).toBe('denied');
  expect(d?.timesMs.taskStartFailure).toBeGreaterThanOrEqual(0);
  expect(JSON.stringify(d)).not.toMatch(/latitude|longitude|session-a|dogId|2026-/);
  expect(() => assertSupportPrivacy({ backgroundLayDiagnostics: d })).not.toThrow();
});

it('preserves repeated lifecycle/permission transitions in order and marks a bounded timeline', async () => {
  const now = jest.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
  try {
    await beginBackgroundLayDiagnostics('cycles');
    const sequence = ['background', 'resume', 'background', 'resume'] as const;
    for (const [i, event] of sequence.entries()) {
      now.mockReturnValue(1_700_000_001_000 + i * 1000);
      await recordBackgroundLayEvent('cycles', event);
    }
    expect((await loadBackgroundLayDiagnostics('cycles'))?.timeline).toBeUndefined();
    let diag = await loadBackgroundLayDiagnostics('cycles', { includeTimeline: true });
    expect(diag?.timeline?.events.map(e => e.name)).toEqual(sequence);
    expect(diag?.timeline?.events.map(e => e.tMs)).toEqual([1000, 2000, 3000, 4000]);
    expect(diag?.counts.resume).toBe(2);
    for (let i = 0; i < 130; i++) await recordBackgroundLayEvent('cycles', 'inactive');
    diag = await loadBackgroundLayDiagnostics('cycles', { includeTimeline: true });
    expect(diag?.timeline).toMatchObject({ totalEvents: 134, truncated: true });
    expect(diag?.timeline?.events).toHaveLength(128);
    expect(() => assertSupportPrivacy(diag)).not.toThrow();
  } finally { now.mockRestore(); }
});

it('separates runtime drops from GPS rejects, scopes the session and allowlists unknown reasons', async () => {
  access.setDiagnosticsSession('qa');
  access.resolveDiagnosticsAccess('qa', access.getDiagnosticsAccessSnapshot().generation, true);
  try {
    await beginBackgroundLayDiagnostics('a'); await beginBackgroundLayDiagnostics('b');
    await recordBackgroundLayEvent('a', 'onFixRejected', 2, 'accuracy');
    await recordBackgroundLayEvent('a', 'backgroundSessionMismatch', 1, 'fix_before_session_start');
    await recordBackgroundLayEvent('a', 'backgroundSessionMismatch', 2, 'dog_mismatch');
    await recordBackgroundLayEvent('a', 'backgroundSessionMismatch', 1, 'private-session-id');
    await recordBackgroundLayEvent('a', 'backgroundDuplicateDropped', 3);
    await recordBackgroundLayEvent('a', 'backgroundFinalizedSessionDropped', 1);
    await recordBackgroundLayEvent('b', 'backgroundSessionMismatch', 7, 'registry_mismatch');
    expect((await loadBackgroundLayDiagnostics('a'))?.runtimeDropReasons).toBeUndefined();
    const diag = await loadBackgroundLayDiagnostics('a', { includeRuntimeDropReasons: true });
    expect(diag?.rejectReasons).toEqual({ accuracy: 2 });
    expect(diag?.runtimeDropReasons).toEqual({ fix_before_session_start: 1, dog_mismatch: 2, unknown: 1, duplicate: 3, session_finalized: 1 });
    expect(JSON.stringify(diag?.runtimeDropReasons)).not.toContain('private-session-id');
    expect(diag?.counts.backgroundSessionMismatch).toBe(4);
    expect(() => assertSupportPrivacy(diag)).not.toThrow();
    access.revokeDiagnosticsAccess();
    expect((await loadBackgroundLayDiagnostics('a', { includeRuntimeDropReasons: true }))?.runtimeDropReasons).toBeUndefined();
  } finally { access.revokeDiagnosticsAccess(); access.setDiagnosticsSession(null); }
});

it('rechecks personal QA authority after async storage access', async () => {
  access.setDiagnosticsSession('qa');
  access.resolveDiagnosticsAccess('qa', access.getDiagnosticsAccessSnapshot().generation, true);
  await beginBackgroundLayDiagnostics('a');
  await recordBackgroundLayEvent('a', 'backgroundSessionMismatch', 1, 'dog_mismatch');
  const pending = loadBackgroundLayDiagnostics('a', { includeRuntimeDropReasons: true });
  access.setDiagnosticsSession('other');
  expect((await pending)?.runtimeDropReasons).toBeUndefined();
  access.revokeDiagnosticsAccess(); access.setDiagnosticsSession(null);
});

// ── Akku: gesammelte Zähler (2026-12-18) ─────────────────────────────────────
const eventKeys = (sessionId: string) => [...mockData.keys()].filter(k => k.startsWith(`anyvo.bgLayDiag.v1::${sessionId}::event::`));

it('Akku: Zähler pro GPS-Punkt landen gesammelt in wenigen Einträgen statt einem je Ereignis', async () => {
  await beginBackgroundLayDiagnostics('s');
  for (let i = 0; i < 300; i++) {
    await recordBackgroundLayEvent('s', 'onFixReceived');
    await recordBackgroundLayEvent('s', i % 3 ? 'onFixAccepted' : 'onFixRejected', 1, i % 3 ? undefined : 'accuracy');
    await recordBackgroundLayEvent('s', 'taskCallback');
  }
  await recordBackgroundLayEvent('s', 'background');            // seltener Übergang: sofort einzeln
  expect(eventKeys('s')).toHaveLength(1);
  await flushBackgroundLayDiagnostics();
  expect(eventKeys('s')).toHaveLength(2);                        // früher: 901
  const d = await loadBackgroundLayDiagnostics('s');
  expect(d?.counts.onFixReceived).toBe(300);
  expect(d?.counts.onFixAccepted).toBe(200);
  expect(d?.rejectReasons).toEqual({ accuracy: 100 });
  expect(d?.counts.taskCallback).toBe(300);
  expect(d?.counts.background).toBe(1);
});

it('Akku: Auswertung schreibt noch Gesammeltes vorher, Ende der Aufnahme ebenfalls', async () => {
  await beginBackgroundLayDiagnostics('s');
  await recordBackgroundLayEvent('s', 'onFixReceived', 3);
  expect((await loadBackgroundLayDiagnostics('s'))?.counts.onFixReceived).toBe(3);
  await recordBackgroundLayEvent('s', 'onFixReceived', 2);
  await endBackgroundLayDiagnostics('s');
  expect(eventKeys('s')).toHaveLength(2);
  expect((await loadBackgroundLayDiagnostics('s'))?.counts.onFixReceived).toBe(5);
});

// Ereignisse im alten Format (ein Eintrag je Ereignis) direkt schreiben, wie es frühere Versionen taten.
function writeLegacy(sessionId: string, startedAt: number, events: { name: string; at: number; count: number; reason?: string }[]) {
  mockData.set(`anyvo.bgLayDiag.v1::${sessionId}::meta`, JSON.stringify({ startedAt }));
  events.forEach((e, i) => mockData.set(`anyvo.bgLayDiag.v1::${sessionId}::event::legacy-${i}`, JSON.stringify(e)));
}
const legacyEvents = (t0: number) => {
  const out: { name: string; at: number; count: number; reason?: string }[] = [
    { name: 'taskStartAttempt', at: t0 + 1, count: 1 }, { name: 'taskStartSuccess', at: t0 + 2, count: 1 },
    { name: 'taskRegistered', at: t0 + 3, count: 1, reason: 'true' }, { name: 'backgroundPermission', at: t0 + 4, count: 1, reason: 'granted' },
  ];
  for (let i = 0; i < 200; i++) {
    out.push({ name: 'onFixReceived', at: t0 + 1000 + i * 1000, count: 1 });
    out.push(i % 4 ? { name: 'onFixAccepted', at: t0 + 1000 + i * 1000, count: 1 } : { name: 'onFixRejected', at: t0 + 1000 + i * 1000, count: 1, reason: i % 8 ? 'accuracy' : 'jump' });
    out.push({ name: 'locationsReceived', at: t0 + 1000 + i * 1000, count: 2 });
    if (i % 50 === 0) out.push({ name: 'backgroundSessionMismatch', at: t0 + 1000 + i * 1000, count: 1, reason: 'dog_mismatch' });
    if (i === 100) out.push({ name: 'background', at: t0 + 101_000, count: 1 }, { name: 'foreground', at: t0 + 140_000, count: 1 });
  }
  out.push({ name: 'taskStopSuccess', at: t0 + 300_000, count: 1 });
  return out;
};

it('Zusammenfassen alter Diagnosen ändert die Auswertung nicht und entfernt die Einzeleinträge', async () => {
  const token = jest.spyOn(access, 'diagnosticsAccessToken').mockReturnValue('qa');
  try {
    writeLegacy('old', 1_700_000_000_000, legacyEvents(1_700_000_000_000));
    const opts = { includeTimeline: true, includeRuntimeDropReasons: true };
    const before = await loadBackgroundLayDiagnostics('old', opts);
    const keysBefore = eventKeys('old').length;
    const removed = await compactBackgroundLayDiagnostics();
    expect(removed).toBeGreaterThan(600);
    expect(eventKeys('old').length).toBeLessThan(15);              // 1 Sammeleintrag + seltene Übergänge
    expect(eventKeys('old').length + removed - 1).toBe(keysBefore);
    expect(await loadBackgroundLayDiagnostics('old', opts)).toEqual(before);
    expect(await compactBackgroundLayDiagnostics()).toBe(0);      // zweiter Lauf: nichts mehr zu tun
  } finally { token.mockRestore(); }
});

it('Zusammenfassen lässt die laufende Aufnahme, kleine Diagnosen und Unlesbares unangetastet', async () => {
  writeLegacy('running', 1_700_000_000_000, legacyEvents(1_700_000_000_000));
  mockData.set('anyvo.bgLayDiag.v1::active', JSON.stringify({ sessionId: 'running', startedAt: 1_700_000_000_000 }));
  writeLegacy('small', 1_700_000_000_000, legacyEvents(1_700_000_000_000).slice(0, 20));
  writeLegacy('broken', 1_700_000_000_000, legacyEvents(1_700_000_000_000));
  mockData.set('anyvo.bgLayDiag.v1::broken::event::legacy-0', '{kaputt');
  const running = eventKeys('running').length;
  const small = eventKeys('small').length;
  await compactBackgroundLayDiagnostics();
  expect(eventKeys('running')).toHaveLength(running);
  expect(eventKeys('small')).toHaveLength(small);
  expect(mockData.get('anyvo.bgLayDiag.v1::broken::event::legacy-0')).toBe('{kaputt');
  expect(mockData.has('anyvo.bgLayDiag.v1::running::meta')).toBe(true);
});
