import AsyncStorage from '@react-native-async-storage/async-storage';
import { getGassiPlanChoice, listRoutePlans, removeRoutePlan, saveRoutePlan, setGassiPlanChoice, setPickedRoutePlan, takePickedRoutePlan, takePickedRoutePlanInfo } from '../storage';
import { ROUTE_LIMITS } from '../model';

const pts = [{ latitude: 47, longitude: 8.5 }, { latitude: 47.001, longitude: 8.5 }];
const plan = (id: string, name = 'Runde') => ({ id, name, shape: 'line' as const, points: pts, updatedAt: 0 });

beforeEach(async () => { await AsyncStorage.clear(); });

describe('Strecken-Speicher', () => {
  it('speichert je Konto getrennt, neueste zuerst', async () => {
    await saveRoutePlan('u1', plan('a', 'Alt'), 1);
    await saveRoutePlan('u1', plan('b', 'Neu'), 2);
    await saveRoutePlan('u2', plan('c'), 3);
    expect((await listRoutePlans('u1')).map(p => p.name)).toEqual(['Neu', 'Alt']);
    expect((await listRoutePlans('u2')).map(p => p.id)).toEqual(['c']);
    expect(await listRoutePlans(null)).toEqual([]);
  });
  it('ändert nur die bearbeitete Strecke und löscht nur die gewählte', async () => {
    await saveRoutePlan('u1', plan('a', 'A'), 1);
    await saveRoutePlan('u1', plan('b', 'B'), 2);
    await saveRoutePlan('u1', plan('a', 'A2'), 3);
    expect((await listRoutePlans('u1')).map(p => p.name)).toEqual(['A2', 'B']);
    await removeRoutePlan('u1', 'a');
    expect((await listRoutePlans('u1')).map(p => p.name)).toEqual(['B']);
  });
  it('überschreibt einen unlesbaren Speicher nie', async () => {
    await AsyncStorage.setItem('anyvo.routePlans.v1.u1', '{kaputt');
    await expect(saveRoutePlan('u1', plan('a'))).rejects.toThrow('STORAGE');
    expect(await AsyncStorage.getItem('anyvo.routePlans.v1.u1')).toBe('{kaputt');
  });
  it('behält Einträge, die diese Version nicht lesen kann, beim Speichern', async () => {
    const fremd = { id: 'zukunft', schema: 2, pfad: 'anderes Format' };
    await AsyncStorage.setItem('anyvo.routePlans.v1.u1', JSON.stringify([{ ...plan('a', 'A'), updatedAt: 1 }, fremd]));
    await saveRoutePlan('u1', plan('b', 'B'), 2);
    await saveRoutePlan('u1', plan('a', 'A2'), 3);
    const stored = JSON.parse((await AsyncStorage.getItem('anyvo.routePlans.v1.u1')) as string);
    expect(stored).toHaveLength(3);
    expect(stored).toContainEqual(fremd);
    expect((await listRoutePlans('u1')).map(p => p.name)).toEqual(['A2', 'B']);
  });
  it('Grenze 100 Strecken', async () => {
    const many = Array.from({ length: ROUTE_LIMITS.plans }, (_, i) => ({ ...plan(`p${i}`), updatedAt: i }));
    await AsyncStorage.setItem('anyvo.routePlans.v1.u1', JSON.stringify(many));
    await expect(saveRoutePlan('u1', plan('neu'))).rejects.toThrow('LIMIT');
    await expect(saveRoutePlan('u1', plan('p3', 'Geändert'))).resolves.toMatchObject({ name: 'Geändert' });
  });
  it('gleichzeitiges Speichern verliert nichts', async () => {
    await Promise.all([saveRoutePlan('u1', plan('a')), saveRoutePlan('u1', plan('b')), saveRoutePlan('u1', plan('c'))]);
    expect((await listRoutePlans('u1')).length).toBe(3);
  });
  it('Gassi-Auswahl und Rückgabe an den Start-Bildschirm', async () => {
    await setGassiPlanChoice('u1', 'a');
    expect(await getGassiPlanChoice('u1')).toBe('a');
    await setGassiPlanChoice('u1', null);
    expect(await getGassiPlanChoice('u1')).toBeNull();
    setPickedRoutePlan('zughund', 'x');
    expect(takePickedRoutePlan('gassi')).toBeNull();
    expect(takePickedRoutePlan('zughund')).toBe('x');
    expect(takePickedRoutePlan('zughund')).toBeNull();
  });

  it('meldet, ob die zurückgegebene Strecke gespeichert wurde (Bearbeiten aus dem Gassi-Modus)', () => {
    setPickedRoutePlan('gassi', 'a', true);
    expect(takePickedRoutePlanInfo('zughund')).toBeNull();
    expect(takePickedRoutePlanInfo('gassi')).toEqual({ id: 'a', saved: true });
    expect(takePickedRoutePlanInfo('gassi')).toBeNull();
    setPickedRoutePlan('gassi', 'b');
    expect(takePickedRoutePlanInfo('gassi')).toEqual({ id: 'b', saved: false });
  });
});
