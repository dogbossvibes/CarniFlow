import { parseZughundData, ZUGHUND_DATA_VERSION } from '@/features/zughund/model';
import { parseActiveRun } from '@/features/zughund/recorder';
import { GASSI_DATA_VERSION, parseGassiData } from '@/features/gassi/model';
import { parseActiveWalk } from '@/features/gassi/recorder';

// Bestehende Läufe/Spaziergänge und laufende Aufnahmen ohne geplante Strecke bleiben lesbar.
const plan = { id: 'p-1', name: 'Waldrunde', shape: 'loop', points: [{ latitude: 47, longitude: 8.5 }, { latitude: 47.001, longitude: 8.5 }] };

describe('Rückwärtskompatibel', () => {
  it('Zughund-Lauf: ohne plannedRoute unverändert, mit → Name und Länge', () => {
    const base = { version: ZUGHUND_DATA_VERSION, discipline: 'canicross', distanceM: 4000 };
    expect(parseZughundData(base)).not.toHaveProperty('plannedRoute');
    expect(parseZughundData({ ...base, plannedRoute: { name: 'Waldrunde', distanceM: 4340 } })!.plannedRoute).toEqual({ name: 'Waldrunde', distanceM: 4340 });
    expect(parseZughundData({ ...base, plannedRoute: { name: 'x', distanceM: 'viel' } })).not.toHaveProperty('plannedRoute');
  });
  it('Zughund-Puffer: alter Puffer ohne Strecke, neuer mit Kopie', () => {
    const base = { version: 1, sessionId: 's', userId: 'u', discipline: 'canicross', startedAt: 1, points: [] };
    expect(parseActiveRun(base)!.routePlan).toBeNull();
    expect(parseActiveRun({ ...base, routePlan: plan })!.routePlan).toEqual(plan);
  });
  it('Gassi: Daten und Puffer', () => {
    expect(parseGassiData({ version: GASSI_DATA_VERSION, dogIds: [], distanceM: 1 })).not.toHaveProperty('plannedRoute');
    expect(parseGassiData({ version: GASSI_DATA_VERSION, plannedRoute: { name: 'Bach', distanceM: 2400 } })!.plannedRoute).toEqual({ name: 'Bach', distanceM: 2400 });
    const w = { version: 1, walkId: 'w', userId: 'u', startedAt: 1 };
    expect(parseActiveWalk(w)!.routePlan).toBeNull();
    expect(parseActiveWalk({ ...w, routePlan: plan })!.routePlan).toEqual(plan);
  });
});
