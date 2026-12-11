import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { readFileSync } from 'fs';
import { Text } from 'react-native';
import { TrainerStartCard } from '../TrainerStartCard';
import { buildMyTrainerView } from '../myTrainerModel';

jest.mock('../i18nStart', () => ({ useTrainerStartT: () => (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('expo-linear-gradient', () => ({ LinearGradient: 'LinearGradient' }));
jest.mock('@/lib/haptics', () => ({ haptic: { light: jest.fn() } }));
// Animierte Knöpfe rendern sonst nach Testende nach (Fehler «Jest environment has been torn down» in CI).
jest.mock('@/components/ui/AnimatedPressable', () => ({ AnimatedPressable: 'AnimatedPressable' }));

let view: ReactTestRenderer | undefined;
afterEach(() => { if (view) act(() => { view!.unmount(); }); view = undefined; });
const texts = () => view!.root.findAllByType(Text).map(n => [n.props.children].flat().join(''));
const press = (label: string) => act(() => view!.root.findAll(n => typeof n.props.onPress === 'function' && String(n.props.accessibilityLabel ?? '').startsWith(label))[0].props.onPress());

describe('Trainer-Hub: So startest du (11.12.2026)', () => {
  test('ohne Profil: Profil anlegen zuerst, Einladen führt auch dorthin, kein Teilen-Knopf', () => {
    const h = { onProfile: jest.fn(), onShare: jest.fn(), onDates: jest.fn() };
    act(() => { view = TestRenderer.create(<TrainerStartCard code={null} {...h} />); });
    expect(texts()).toEqual(expect.arrayContaining(['startProfileTodo', 'startInvite', 'startDates']));
    expect(texts()).not.toContain('startShare');
    press('startInvite'); expect(h.onProfile).toHaveBeenCalledTimes(1); expect(h.onShare).not.toHaveBeenCalled();
    press('startDates'); expect(h.onDates).toHaveBeenCalledTimes(1);
  });

  test('mit Profil: Haken und Code, Teilen-Knopf teilt', () => {
    const h = { onProfile: jest.fn(), onShare: jest.fn(), onDates: jest.fn() };
    act(() => { view = TestRenderer.create(<TrainerStartCard code="CANIS-1234" {...h} />); });
    expect(texts()).toEqual(expect.arrayContaining(['startProfileDone', 'startProfileCode:{"code":"CANIS-1234"}']));
    press('startInvite'); expect(h.onShare).toHaveBeenCalledTimes(1);
    press('startShare'); expect(h.onShare).toHaveBeenCalledTimes(2);
  });
});

describe('Seite «Meine Trainer:in»: nur Daten dieser Trainer:in', () => {
  const plan = (id: string, trainer_id: string) => ({ id, trainer_id, title: id, discipline: null, notes: null, steps: [], shared_with: ['me'], created_at: '' });
  const poll = (id: string, trainer_id: string, status: 'offen' | 'abgeschlossen') => ({ id, trainer_id, trainer_name: 'S', training_arten: [], notiz: null, status, created_at: '' });
  test('filtert Pläne und offene Umfragen nach Trainer:in, nächstes Training aus allen Gruppen', () => {
    const now = Date.parse('2026-12-11T10:00:00Z');
    const item = { kind: 'plan', planId: 'p', groupId: 'g', groupTitle: 'Gruppe A', title: 'Fährte', startsAtMs: now + 86400000, durationMinutes: 60, meetingPoint: null, batchId: null, isLead: false, response: 'yes', signup: { open: false, seats: null, closesAtMs: null, closed: false, inCount: 0, waitCount: 0, myStatus: null, myWaitPos: null, people: null } };
    const v = buildMyTrainerView('t1', {
      plans: [plan('a', 't1'), plan('b', 't2')],
      polls: [poll('x', 't1', 'offen'), poll('y', 't1', 'abgeschlossen'), poll('z', 't2', 'offen')],
      trainings: { items: [item as never], openPolls: [] },
      nowMs: now,
    });
    expect(v.plans.map(p => p.id)).toEqual(['a']);
    expect(v.openPolls.map(p => p.id)).toEqual(['x']);
    expect(v.next?.title).toBe('Fährte');
  });
  test('fehlende Teile ergeben leere Listen statt Fehler', () => {
    expect(buildMyTrainerView('t1', { plans: null, polls: null, trainings: null, nowMs: 0 })).toEqual({ plans: [], openPolls: [], next: null });
  });
});

describe('Trainersuche nur mit Zustimmung', () => {
  const sql = readFileSync('supabase/migrations/20261220130000_trainer_search_opt_in.sql', 'utf8').replace(/--.*$/gm, '');
  test('Migration rein additiv, Standard aus', () => {
    expect(sql).toContain('add column if not exists listed_in_search boolean not null default false');
    expect(sql).not.toMatch(/\b(delete\s+from|truncate|drop\s+|update\s+public\.)/i);
  });
  test('Suche filtert auf Zustimmung, fällt ohne Spalte auf die alte Suche zurück', () => {
    const src = readFileSync('services/trainerService.ts', 'utf8');
    const fn = src.match(/export async function searchTrainers[\s\S]*?\n\}/)?.[0] ?? '';
    expect(fn).toContain("req.eq('listed_in_search', true)");
    expect(fn).toContain("=== '42703'");
  });
});
