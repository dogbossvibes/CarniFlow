import { RING_CLASSES, SOURCES, classById, classesFor, nameOf } from '../catalog';

// Zahlen gegen die gültigen Ordnungen (Stand 12.12.2026):
// FCI Obedience 1.1.2025, TKAMO/SKG 1.1.2025, VDH 1.1.2025, FCI-Mondioring 1.11.2023.
describe('Obedience-Katalog', () => {
  const ob = RING_CLASSES.filter(c => c.sport === 'obedience');

  it('jede Klasse hat Koeffizienten-Summe 32 = 320 Punkte', () => {
    for (const c of ob) {
      expect(c.exercises.reduce((s, e) => s + (e.coefficient ?? 0), 0)).toBe(32);
      expect(c.exercises.reduce((s, e) => s + e.maxPoints, 0)).toBe(320);
      expect(c.maxTotal).toBe(320);
    }
  });

  it('Übungszahl je Klasse wie in den Ordnungen', () => {
    expect(classById('ob-ch-beginners')!.exercises).toHaveLength(10);
    expect(classById('ob-vdh-beginner')!.exercises).toHaveLength(11);
    expect(classById('ob-1')!.exercises).toHaveLength(9);
    expect(classById('ob-2')!.exercises).toHaveLength(10);
    expect(classById('ob-3')!.exercises).toHaveLength(10);
  });

  it('Klasse 3 hat keinen Gesamteindruck, Klassen 1 und 2 schon (Koeffizient 2)', () => {
    const general = (id: string) => classById(id)!.exercises.find(e => e.name.de === 'Gesamteindruck');
    expect(general('ob-1')?.coefficient).toBe(2);
    expect(general('ob-2')?.coefficient).toBe(2);
    expect(general('ob-3')).toBeUndefined();
  });

  it('Qualifikation 256 / 224 / 192', () => {
    expect(classById('ob-1')!.grades.map(g => g.min)).toEqual([256, 224, 192]);
  });

  it('Regelwerk wählt die Beginners-Klasse, 1 bis 3 sind gleich', () => {
    expect(classesFor('obedience', 'ch').map(c => c.id)).toEqual(['ob-ch-beginners', 'ob-1', 'ob-2', 'ob-3']);
    expect(classesFor('obedience', 'vdh').map(c => c.id)).toEqual(['ob-vdh-beginner', 'ob-1', 'ob-2', 'ob-3']);
    expect(classesFor('obedience', 'fci').map(c => c.id)).toEqual(['ob-1', 'ob-2', 'ob-3']);
  });
});

describe('Mondioring-Katalog', () => {
  it('Kategorien 200 / 300 / 400 Punkte inkl. Sprung-Wahl', () => {
    for (const [id, total] of [['mr-1', 200], ['mr-2', 300], ['mr-3', 400]] as const) {
      const c = classById(id)!;
      const fixed = c.exercises.filter(e => !e.jumpChoice).reduce((s, e) => s + e.maxPoints, 0);
      const choice = c.exercises.filter(e => e.jumpChoice).map(e => e.maxPoints);
      expect(new Set(choice).size).toBeLessThanOrEqual(1);
      expect(fixed + (c.jumpsToChoose ?? 0) * (choice[0] ?? 0)).toBe(total);
      expect(c.maxTotal).toBe(total);
    }
  });

  it('Kat. II: Hürde Pflicht (20), ein weiterer Sprung wählbar', () => {
    const c = classById('mr-2')!;
    expect(c.exercises.find(e => e.id === 'mr-2-hurdle')).toMatchObject({ maxPoints: 20 });
    expect(c.exercises.find(e => e.id === 'mr-2-hurdle')?.jumpChoice).toBeUndefined();
    expect(c.jumpsToChoose).toBe(1);
  });

  it('Aufstieg: 2× 160/200 und 2× 240/300', () => {
    expect(classById('mr-1')!.promotion).toEqual({ minPoints: 160, times: 2, nextClassId: 'mr-2' });
    expect(classById('mr-2')!.promotion).toEqual({ minPoints: 240, times: 2, nextClassId: 'mr-3' });
    expect(classById('mr-3')!.grades.map(g => g.min)).toEqual([360, 340, 320, 300]);
  });
});

describe('allgemein', () => {
  it('IDs sind eindeutig', () => {
    const ids = RING_CLASSES.flatMap(c => [c.id, ...c.exercises.map(e => e.id)]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('jede Übung hat Namen in de/en/fr/it', () => {
    for (const c of RING_CLASSES) for (const e of c.exercises) {
      for (const l of ['de', 'en', 'fr', 'it'] as const) expect(e.name[l].trim().length).toBeGreaterThan(0);
    }
  });

  it('nameOf fällt für gsw und Unbekanntes auf Deutsch zurück', () => {
    const e = classById('ob-1')!.exercises[1];
    expect(nameOf(e.name, 'gsw')).toBe('Freifolge');
    expect(nameOf(e.name, 'fr')).toBe('Marche au pied');
  });

  it('Quellen tragen Gültigkeitsdatum', () => {
    expect(SOURCES.fciObedience.validFrom).toBe('2025-01-01');
    expect(SOURCES.fciMondioring.validFrom).toBe('2023-11-01');
  });
});
