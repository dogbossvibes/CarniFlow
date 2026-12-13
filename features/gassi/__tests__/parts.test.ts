import { readFileSync } from 'fs';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/localDb/client', () => ({ getLocalDb: jest.fn() }));
jest.mock('@/features/training/repositories/localTrainingRepository', () => ({}));
jest.mock('@/features/sync/repositories/syncQueueRepository', () => ({}));
import { parseFieldCommand } from '@/features/voice/services/fieldVoiceCommands';
import { applyFixes, parseActiveWalk, pausedMsAt, walkEndMs, STALE_END_MS, type ActiveWalk } from '../recorder';
import { parseGoalCache, pickStartDogs } from '../settings';
import { nextSundayTen, reminderBody } from '../reminder';
import { planThumb } from '../thumb';
import { mergeWalks, summarizeLocalWalk, summarizeRemoteWalk } from '../repository';
import { walkVoiceStep } from '../voice';
import { gassiResources } from '../i18n';

const base: ActiveWalk = {
  version: 1, walkId: 'w1', userId: 'u1', dogIds: ['a'], routeMode: 'noHome', tempC: null, startedAt: 1_000_000,
  points: [], marks: [], pausedAt: null, pausedMs: 0, lastAccuracy: null, jumpCandidates: [],
};
const fix = (north: number, sec: number) => ({ lat: 47.37 + north / 111_320, lng: 8.54, t: 1_000_000 + sec * 1000, accuracy: 6 });

describe('Gassi: laufende Aufnahme (Absturzschutz)', () => {
  it('liest den Zwischenspeicher robust, Unsinn ergibt null', () => {
    const w = parseActiveWalk(JSON.parse(JSON.stringify({ ...base, points: [fix(0, 1), { lat: 'x' }], marks: [{ kind: 'pee', t: 3 }, { kind: 'x', t: 1 }] })));
    expect(w?.points).toHaveLength(1);
    expect(w?.marks).toEqual([{ kind: 'pee', t: 3, lat: null, lng: null }]);
    expect(parseActiveWalk({ version: 2 })).toBeNull();
    expect(parseActiveWalk('kaputt')).toBeNull();
  });

  it('nimmt Punkte nur ausserhalb der Pause auf', () => {
    const live = applyFixes(base, [fix(0, 1), fix(4, 4)]);
    expect(live.points).toHaveLength(2);
    expect(live.lastAccuracy).toBe(6);
    const paused = applyFixes({ ...live, pausedAt: 1_000_000 + 5000 }, [fix(8, 7)]);
    expect(paused.points).toHaveLength(2);
  });

  it('Pausenzeit zählt die laufende Pause mit', () => {
    expect(pausedMsAt({ pausedAt: 10_000, pausedMs: 5000 }, 16_000)).toBe(11_000);
    expect(pausedMsAt({ pausedAt: null, pausedMs: 5000 }, 16_000)).toBe(5000);
  });

  it('Ende = jetzt; nur ein unterbrochener, liegengebliebener Spaziergang endet beim letzten Punkt', () => {
    const w = { ...base, points: [fix(0, 60)] };
    const later = w.points[0].t + STALE_END_MS + 60_000;
    expect(walkEndMs(w, later, false)).toBe(later);               // lange auf der Bank gesessen: zählt
    expect(walkEndMs(w, later, true)).toBe(w.points[0].t);         // Akku leer, Stunden später geöffnet
    expect(walkEndMs(w, w.points[0].t + 60_000, true)).toBe(w.points[0].t + 60_000);
  });
});

describe('Gassi: Einstellungen und Erinnerung', () => {
  it('Ziel-Kopie: offline gesetzte Ziele bleiben als «ausstehend» erhalten', () => {
    const c = parseGoalCache({ goals: { a: { unit: 'min', target: 300 }, b: { unit: 'xx' } }, pending: ['a', 'b', 7] });
    expect(c.goals).toEqual({ a: { unit: 'min', target: 300 } });
    expect(c.pending).toEqual(['a']);
    expect(parseGoalCache(null)).toEqual({ goals: {}, pending: [] });
  });

  it('Start-Hunde: zuletzt gewählte, sonst die ersten 4; gelöschte Hunde fallen weg', () => {
    expect(pickStartDogs(['b', 'x'], ['a', 'b', 'c'])).toEqual(['b']);
    expect(pickStartDogs([], ['a', 'b', 'c', 'd', 'e'])).toEqual(['a', 'b', 'c', 'd']);
    expect(pickStartDogs(['x'], ['a'])).toEqual(['a']);
  });

  it('Erinnerung am nächsten Sonntag 10:00, nur bei Hunden unter 70 %', () => {
    const thu = new Date(2026, 11, 10, 18, 0).getTime();
    const sun = new Date(nextSundayTen(thu));
    expect([sun.getDay(), sun.getHours(), sun.getDate()]).toEqual([0, 10, 13]);
    const sunLate = new Date(2026, 11, 13, 11, 0).getTime();
    expect(new Date(nextSundayTen(sunLate)).getDate()).toBe(20);
    const line = (d: { name: string; leftText: string }) => `${d.name}: noch ${d.leftText}`;
    expect(reminderBody([{ name: 'Malu', ratio: 0.5, hasGoal: true, leftText: '2:30 h' }, { name: 'Nyame', ratio: 0.9, hasGoal: true, leftText: '1 km' }], line)).toBe('Malu: noch 2:30 h');
    expect(reminderBody([{ name: 'Malu', ratio: 0, hasGoal: false, leftText: '' }], line)).toBeNull();
  });
});

describe('Gassi: Routen-Vorschau', () => {
  it('passt die Route ins Bild und zeigt nur Heimzonen im Ausschnitt', () => {
    const route = [[[47.37, 8.54, 0], [47.372, 8.541, 60]], [[47.374, 8.542, 120], [47.375, 8.543, 180]]] as [number, number, number][][];
    const plan = planThumb(route, [{ id: 'h', lat: 47.3715, lng: 8.5405, radiusM: 50 }, { id: 'weit', lat: 48, lng: 9, radiusM: 50 }],
      [{ kind: 'pee', t: 10, lat: 47.372, lng: 8.541 }, { kind: 'poo', t: 20, lat: null, lng: null }], 300, 150);
    expect(plan.paths).toHaveLength(2);
    expect(plan.zones).toHaveLength(1);
    expect(plan.marks).toHaveLength(1);
    for (const p of [plan.start!, plan.end!]) {
      expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThanOrEqual(300);
      expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y).toBeLessThanOrEqual(150);
    }
    expect(plan.end!.y).toBeLessThan(plan.start!.y);           // Norden oben
    expect(planThumb([], [], [], 300, 150).paths).toEqual([]);
  });
});

describe('Gassi: Verlauf lesen', () => {
  const payload = JSON.stringify({ gassi: { version: 1, dogIds: ['a', 'b'], distanceM: 2000, durationS: 1800, routeMode: 'none', route: [], marks: [{ kind: 'poo', t: 4 }], homeCut: false, note: null } });
  it('fasst lokale und Server-Zeilen zusammen, lokal gewinnt, gelöschte fehlen', () => {
    const local = summarizeLocalWalk({ local_id: 'l1', dog_id: 'a', started_at: '2026-12-10T08:00:00Z', created_at: null, payload_json: payload, type: 'gassi', deleted_at: null });
    expect(local).toMatchObject({ id: 'l1', dogIds: ['a', 'b'], distanceM: 2000, durationS: 1800, marks: { pee: 0, poo: 1 } });
    expect(summarizeLocalWalk({ local_id: 'x', dog_id: 'a', started_at: null, created_at: null, payload_json: payload, type: 'track', deleted_at: null })).toBeNull();
    expect(summarizeLocalWalk({ local_id: 'x', dog_id: 'a', started_at: null, created_at: null, payload_json: payload, type: 'gassi', deleted_at: '2026-12-10' })).toBeNull();
    const remote = summarizeRemoteWalk({ id: 'l1', type: 'gassi', dog_id: 'a', started_at: '2026-12-10T08:00:00Z', distance_meters: 1, duration_seconds: 1, dog_ids: ['a'] });
    const other = summarizeRemoteWalk({ id: 'r2', type: 'gassi', dog_id: 'c', started_at: '2026-12-11T08:00:00Z', distance_meters: '500', duration_seconds: 600, dog_ids: null });
    const gone = summarizeRemoteWalk({ id: 'r3', type: 'gassi', dog_id: 'c', started_at: '2026-12-09T08:00:00Z' });
    const merged = mergeWalks([local!], [remote!, other!, gone!], ['r3']);
    expect(merged.map(w => w.id)).toEqual(['r2', 'l1']);
    expect(merged[1].distanceM).toBe(2000);
    expect(merged[0]).toMatchObject({ dogIds: ['c'], distanceM: 500 });
  });
});

describe('Gassi: Sprachsteuerung', () => {
  const walk = (t: string) => parseFieldCommand(t, 'walk');
  it.each([['Pipi', 'pee'], ['bisi', 'pee'], ['Kot', 'poo'], ['Gaggi', 'poo'], ['Häufchen', 'poo']])('%s markiert %s', (text, mark) => {
    expect(walk(text)).toEqual({ type: 'MARK', mark });
  });
  it('Pause, Weiter, Stand und Beenden wie beim Lauf; Pipi/Kot nur beim Spaziergang', () => {
    expect(walk('Pause')?.type).toBe('PAUSE');
    expect(walk('weiter')?.type).toBe('RESUME');
    expect(walk('wie weit')?.type).toBe('STATUS');
    expect(walk('Gassi beenden')?.type).toBe('END');
    expect(walk('Fuss')).toBeNull();
    expect(parseFieldCommand('Pipi', 'run')).toBeNull();
    expect(parseFieldCommand('Kot', 'lay')).toBeNull();
  });
  it('ordnet Wirkungen den Tasten zu; «Stopp» beendet nie ohne «Ja»', () => {
    expect(walkVoiceStep({ kind: 'control', command: { type: 'MARK', mark: 'poo' } })).toEqual({ run: 'mark', mark: 'poo' });
    expect(walkVoiceStep({ kind: 'control', command: { type: 'PAUSE' } }).run).toBe('pause');
    expect(walkVoiceStep({ kind: 'ask_end' }).run).toBe('ask_end');
    expect(walkVoiceStep({ kind: 'end_confirmed' })).toEqual({ run: 'finish' });
    expect(walkVoiceStep({ kind: 'ignored' })).toEqual({ run: 'none' });
  });
});

describe('Gassi: Texte', () => {
  it('alle Sprachen haben alle Texte, nicht leer, mit denselben Platzhaltern', () => {
    const keys = Object.keys(gassiResources.de) as (keyof typeof gassiResources.de)[];
    for (const lang of ['gsw', 'en', 'fr', 'it'] as const) {
      const dict = gassiResources[lang];
      expect(Object.keys(dict).sort()).toEqual([...keys].sort());
      for (const k of keys) {
        expect(dict[k].trim()).not.toBe('');
        const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
        expect([lang, k, ph(dict[k])]).toEqual([lang, k, ph(gassiResources.de[k])]);
      }
    }
  });
  it('Zielwert ist ausdrücklich keine tierärztliche Empfehlung', () => {
    expect(gassiResources.de.startHint).toMatch(/keine tierärztliche Empfehlung/);
    expect(gassiResources.en.startHint).toMatch(/not veterinary advice/);
  });
});

describe('Gassi: Migration Wochenziele', () => {
  const sql = readFileSync('supabase/migrations/20261224120000_dog_walk_goals.sql', 'utf8');
  it('ist rein additiv: nur eine neue Tabelle, nichts wird geändert oder gelöscht', () => {
    expect(sql).toMatch(/create table if not exists public\.dog_walk_goals/);
    expect(sql).not.toMatch(/\b(drop table|truncate|delete from|alter table public\.(dogs|training_sessions))\b/i);
    expect(sql).not.toMatch(/\bupdate public\./i);
  });
  it('nur die Besitzerin liest und schreibt, anon hat keinen Zugriff', () => {
    for (const op of ['select', 'insert', 'update', 'delete']) {
      expect(sql).toMatch(new RegExp(`dog_walk_goals_${op} on public\\.dog_walk_goals[\\s\\S]*?owner_id = auth\\.uid\\(\\) and public\\.health_dog_owner_matches\\(dog_id, owner_id\\)`));
    }
    expect(sql).toContain('alter table public.dog_walk_goals enable row level security');
    expect(sql).toContain('revoke all on public.dog_walk_goals from anon');
  });
  it('prüft Einheit und Grenzen wie die App', () => {
    expect(sql).toMatch(/unit in \('min', 'km', 'none'\)/);
    expect(sql).toMatch(/unit = 'min' and target between 30 and 2100/);
    expect(sql).toMatch(/unit = 'km' and target between 1 and 200/);
    expect(sql).toMatch(/on delete cascade/);
  });
});
