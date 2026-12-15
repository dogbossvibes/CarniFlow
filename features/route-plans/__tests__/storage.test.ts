import AsyncStorage from '@react-native-async-storage/async-storage';
import { getGassiPlanChoice, listRoutePlans, newRoutePlansThisMonth, removeRoutePlan, saveRoutePlan, setGassiPlanChoice, setPickedRoutePlan, takePickedRoutePlan, takePickedRoutePlanInfo } from '../storage';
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

describe('Newbie: 2 neue Strecken pro Monat (Entscheid 2026-12-15)', () => {
  const dez = new Date(2026, 11, 15, 12).getTime();
  const jan = new Date(2027, 0, 2, 12).getTime();
  it('dritte neue Strecke im selben Monat wird abgelehnt, die ersten zwei bleiben', async () => {
    await saveRoutePlan('u1', plan('a'), dez, { monthlyNewLimit: 2 });
    await saveRoutePlan('u1', plan('b'), dez + 1, { monthlyNewLimit: 2 });
    await expect(saveRoutePlan('u1', plan('c'), dez + 2, { monthlyNewLimit: 2 })).rejects.toThrow('MONTH_LIMIT');
    expect((await listRoutePlans('u1')).map(p => p.id).sort()).toEqual(['a', 'b']);
    expect(await newRoutePlansThisMonth('u1', dez)).toBe(2);
  });
  it('bestehende Strecken bleiben bearbeitbar, auch wenn das Kontingent aufgebraucht ist', async () => {
    await saveRoutePlan('u1', plan('a', 'A'), dez, { monthlyNewLimit: 2 });
    await saveRoutePlan('u1', plan('b', 'B'), dez, { monthlyNewLimit: 2 });
    await saveRoutePlan('u1', plan('a', 'A2'), dez + 5, { monthlyNewLimit: 2 });
    expect((await listRoutePlans('u1')).map(p => p.name)).toEqual(['A2', 'B']);
  });
  it('Löschen gibt nichts zurück, im neuen Monat geht es wieder', async () => {
    await saveRoutePlan('u1', plan('a'), dez, { monthlyNewLimit: 2 });
    await saveRoutePlan('u1', plan('b'), dez, { monthlyNewLimit: 2 });
    await removeRoutePlan('u1', 'a');
    await expect(saveRoutePlan('u1', plan('c'), dez, { monthlyNewLimit: 2 })).rejects.toThrow('MONTH_LIMIT');
    expect(await newRoutePlansThisMonth('u1', jan)).toBe(0);
    await saveRoutePlan('u1', plan('c'), jan, { monthlyNewLimit: 2 });
    expect((await listRoutePlans('u1')).map(p => p.id).sort()).toEqual(['b', 'c']);
  });
  it('ohne Limit (Active) unbegrenzt, und Konten zählen getrennt', async () => {
    for (const id of ['a', 'b', 'c', 'd']) await saveRoutePlan('u1', plan(id), dez);
    expect(await listRoutePlans('u1')).toHaveLength(4);
    await saveRoutePlan('u2', plan('x'), dez, { monthlyNewLimit: 2 });
    expect(await newRoutePlansThisMonth('u2', dez)).toBe(1);
  });
  it('ein abgelehnter Speicherversuch zählt nicht', async () => {
    // Die Prüfung wirft schon vor dem Speichern (synchron).
    expect(() => saveRoutePlan('u1', { ...plan('a'), name: '' }, dez, { monthlyNewLimit: 2 })).toThrow('NAME');
    expect(await newRoutePlansThisMonth('u1', dez)).toBe(0);
  });
});
