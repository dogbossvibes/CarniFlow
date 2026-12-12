import { buildHomeDueItems, DUE_MAX_ITEMS } from '@/features/home/homeDue';
import { applyLifestyleToHomeConfig, EVERYDAY_HIDDEN_WIDGETS } from '@/features/home/lifestyleHome';
import { DEFAULT_HOME_CONFIG } from '@/stores/homeScreenConfig';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));


const NOW = new Date('2026-12-12T10:00:00');
const dogs = [{ id: 'd1', name: 'Malu' }, { id: 'd2', name: 'Yam' }];
const vac = (id: string, dog: string, type: string, given: string, due: string | null) =>
  ({ id, dog_id: dog, vaccine_type: type, vaccine_name: null, administered_on: given, next_due_on: due });

describe('«Als Nächstes» – Fälligkeiten über alle Hunde', () => {
  it('zeigt nur den neuesten Eintrag je Impfung (alte, erneuerte Impfung ist nicht überfällig)', () => {
    const items = buildHomeDueItems({ dogs, parasites: [], vets: [], vaccinations: [
      vac('alt', 'd1', 'Tollwut', '2025-11-01', '2026-11-01'),
      vac('neu', 'd1', 'Tollwut', '2026-11-05', '2026-12-24'),
    ] }, NOW);
    expect(items.map(i => i.id)).toEqual(['v-neu']);
    expect(items[0]).toMatchObject({ dogName: 'Malu', title: 'Tollwut', days: 12, kind: 'vaccination' });
  });

  it('sortiert nach Dringlichkeit, Überfälliges zuerst, und begrenzt auf vier', () => {
    const items = buildHomeDueItems({ dogs, vets: [], vaccinations: [
      vac('a', 'd1', 'A', '2025-01-01', '2026-12-30'),
      vac('b', 'd2', 'B', '2025-01-01', '2026-12-10'),
      vac('c', 'd1', 'C', '2025-01-01', '2027-01-05'),
      vac('d', 'd2', 'D', '2025-01-01', '2026-12-13'),
      vac('e', 'd2', 'E', '2025-01-01', '2026-12-20'),
    ], parasites: [] }, NOW);
    expect(items).toHaveLength(DUE_MAX_ITEMS);
    expect(items.map(i => i.days)).toEqual([-2, 1, 8, 18]);
  });

  it('lässt Weit-Entferntes, sehr alt Überfälliges, fremde Hunde und kaputte Daten weg', () => {
    const items = buildHomeDueItems({ dogs, parasites: [], vets: [], vaccinations: [
      vac('fern', 'd1', 'A', '2026-01-01', '2027-06-01'),
      vac('uralt', 'd1', 'B', '2024-01-01', '2025-01-01'),
      vac('fremd', 'x9', 'C', '2026-01-01', '2026-12-20'),
      vac('kaputt', 'd2', 'D', '2026-01-01', 'nicht-datum'),
      vac('ohne', 'd2', 'E', '2026-01-01', null),
    ] }, NOW);
    expect(items).toEqual([]);
  });

  it('Parasiten: neuester Eintrag je Art; Tierarzt nur kommend und nicht abgesagt', () => {
    const items = buildHomeDueItems({ dogs, vaccinations: [],
      parasites: [
        { id: 'p1', dog_id: 'd2', treatment_date: '2026-09-01', product: null, treatment_type: 'deworming', next_due_date: '2026-12-01' },
        { id: 'p2', dog_id: 'd2', treatment_date: '2026-12-01', product: 'Milbemax', treatment_type: 'deworming', next_due_date: '2027-01-02' },
        { id: 'p3', dog_id: 'd2', treatment_date: '2026-11-20', product: null, treatment_type: 'flea_tick', next_due_date: '2026-12-20' },
      ],
      vets: [
        { id: 'v1', dog_id: 'd1', appointment_at: '2027-01-08T10:30:00', reason: 'Kontrolle', status: 'planned' },
        { id: 'v2', dog_id: 'd1', appointment_at: '2026-12-20T10:30:00', reason: 'Abgesagt', status: 'cancelled' },
        { id: 'v3', dog_id: 'd1', appointment_at: '2026-12-01T10:30:00', reason: 'Vorbei', status: 'planned' },
      ] }, NOW);
    expect(items.map(i => i.id)).toEqual(['p-p3', 'p-p2', 'vet-v1']);
    expect(items[1]).toMatchObject({ title: 'Milbemax', parasiteType: 'deworming' });
  });
});

describe('Startseite je nach Lebensweise', () => {
  it('Alltag: blendet Trainings-Widgets aus, zeigt «Als Nächstes», behält Reihenfolge und eigene Auswahl', () => {
    const cfg = { ...DEFAULT_HOME_CONFIG, hiddenWidgets: ['connect' as const, 'due' as const] };
    const next = applyLifestyleToHomeConfig(cfg, 'alltag');
    expect(next.widgetOrder).toEqual(cfg.widgetOrder);
    expect(next.hiddenWidgets).toEqual(['connect', ...EVERYDAY_HIDDEN_WIDGETS]);
    expect(next.hiddenWidgets).not.toContain('dogs');
    expect(next.hiddenWidgets).not.toContain('due');
    expect(applyLifestyleToHomeConfig(next, 'alltag').hiddenWidgets).toEqual(next.hiddenWidgets);
  });

  it('Beides: zeigt nur zusätzlich «Als Nächstes»', () => {
    const next = applyLifestyleToHomeConfig(DEFAULT_HOME_CONFIG, 'beides');
    expect(next.hiddenWidgets).toEqual(DEFAULT_HOME_CONFIG.hiddenWidgets.filter((w) => w !== 'due'));
    expect(next.widgetOrder).toEqual(DEFAULT_HOME_CONFIG.widgetOrder);
  });

  it('ändert bei Hundesport, Trainer und ohne Wahl nichts', () => {
    for (const value of ['sport', 'trainer', null] as const) {
      expect(applyLifestyleToHomeConfig(DEFAULT_HOME_CONFIG, value)).toBe(DEFAULT_HOME_CONFIG);
    }
  });
});
