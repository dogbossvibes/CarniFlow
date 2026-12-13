import {
  ALL_BREEDS,
  MIXED_BREED_ID,
  breedDisplayName,
  defaultBreedName,
  getBreed,
  resolveBreedId,
  searchBreeds,
  sizeClassForAdultWeight,
  suggestedAdultSizeClass,
  suggestedAdultSizeClassForBreedText,
} from '@/features/dogs/breeds';
import { FCI_BREEDS } from '@/features/dogs/breeds/fciBreeds.generated';

const names = (q: string, locale: Parameters<typeof searchBreeds>[1]) => searchBreeds(q, locale).map((s) => s.name);

describe('Rassenliste – Daten', () => {
  it('enthält alle 360 FCI-Rassen mit Namen in allen vier Sprachen', () => {
    const base = FCI_BREEDS.filter((b) => !b.varietyOf);
    expect(base).toHaveLength(360);
    expect(new Set(base.map((b) => b.fci)).size).toBe(360);
    for (const b of FCI_BREEDS) {
      for (const lang of ['de', 'fr', 'it', 'en'] as const) {
        expect(b[lang].trim().length).toBeGreaterThan(1);
        expect(b[lang]).not.toMatch(/^[A-ZÄÖÜ\s]{6,}$/); // keine reinen Grossbuchstaben aus der FCI-Liste
      }
      expect(b.group).toBeGreaterThanOrEqual(1);
      expect(b.group).toBeLessThanOrEqual(10);
    }
  });

  it('hat eindeutige IDs, gültige Elternrassen und plausible Gewichte', () => {
    expect(new Set(ALL_BREEDS.map((b) => b.id)).size).toBe(ALL_BREEDS.length);
    for (const b of ALL_BREEDS) {
      for (const parent of b.parents ?? []) expect(getBreed(parent)).not.toBeNull();
      if (b.varietyOf) expect(getBreed(b.varietyOf)?.fci).toBe(b.fci);
      for (const range of Object.values(b.weightKg ?? {})) {
        const [min, max] = range!;
        expect(min !== null || max !== null).toBe(true);
        if (min !== null && max !== null) expect(min).toBeLessThanOrEqual(max);
        for (const v of [min, max]) if (v !== null) { expect(v).toBeGreaterThan(0.5); expect(v).toBeLessThan(100); }
      }
      if (b.kind === 'mix' || b.kind === 'basic') expect(b.weightKg).toBeUndefined();
    }
  });

  it('Werte aus dem Standard stimmen für Stichproben', () => {
    expect(getBreed('fci-166')?.weightKg).toEqual({ male: [30, 40], female: [22, 32] });
    expect(getBreed('fci-15')?.weightKg).toEqual({ male: [25, 30], female: [20, 25] });
    expect(getBreed('fci-218')?.weightKg).toEqual({ any: [1, 3] });
    expect(getBreed('fci-122')?.weightKg).toBeUndefined(); // Labrador-Standard nennt kein Gewicht
  });
});

describe('Name für «Mischling» je Sprache', () => {
  it('ist in jeder App-Sprache übersetzt', () => {
    expect(defaultBreedName('de')).toBe('Mischling');
    expect(defaultBreedName('gsw')).toBe('Mischling');
    expect(defaultBreedName('fr')).toBe('Croisé');
    expect(defaultBreedName('it')).toBe('Meticcio');
    expect(defaultBreedName('en')).toBe('Mixed breed');
  });
});

describe('searchBreeds', () => {
  it('leere Eingabe → Mischling und Unbekannt', () => {
    expect(names('', 'de')).toEqual(['Mischling', 'Unbekannt']);
  });

  it('findet FCI-Rassen am Wortanfang in der App-Sprache', () => {
    const hits = names('Holl', 'de');
    expect(hits.slice(0, 2)).toEqual(['Holländischer Schäferhund', 'Holländischer Smoushund']);
  });

  it('findet über andere Sprachen und Kurzformen, zeigt aber den Namen der App-Sprache', () => {
    expect(names('Dutch Shepherd', 'de')[0]).toBe('Holländischer Schäferhund');
    expect(names('herder', 'de')).toContain('Holländischer Schäferhund');
    expect(names('DSH', 'de')).toEqual(['Deutscher Schäferhund']); // keine Zufallstreffer mitten im Wort bei 3 Buchstaben
    expect(names('berger allemand', 'it')[0]).toBe('Pastore tedesco');
    expect(names('Malinois', 'de')[0]).toBe('Malinois (Belgischer Schäferhund)');
    expect(names('aussie', 'en')[0]).toBe('Australian Shepherd');
  });

  it('häufige Rassen zuerst bei gleich guten Treffern', () => {
    expect(names('pastore', 'it')[0]).toBe('Pastore tedesco');
    expect(names('schäfer', 'de')[0]).toBe('Deutscher Schäferhund');
  });

  it('Mischlinge: «doodle» zeigt Designer-Mischungen', () => {
    const hits = searchBreeds('doodle', 'de');
    expect(hits.map((h) => h.name)).toEqual(expect.arrayContaining(['Labradoodle', 'Goldendoodle', 'Bernedoodle']));
    expect(hits.every((h) => h.entry.kind === 'mix')).toBe(true);
    expect(names('cockapoo', 'fr')).toContain('Cockapoo');
    expect(names('puggle', 'it')).toContain('Puggle');
  });

  it('Französisch: «berger b» → Berger belge (und Varietäten)', () => {
    const hits = names('berger b', 'fr');
    expect(hits).toContain('Berger belge');
    expect(hits).toContain('Berger blanc suisse');
    expect(hits).not.toContain('Berger allemand'); // «b» muss ein eigenes, späteres Wort treffen
  });

  it('ignoriert Gross-/Kleinschreibung und Akzente, Schweizerdeutsch nutzt deutsche Namen', () => {
    expect(names('schaferhund', 'gsw')).toContain('Deutscher Schäferhund');
    expect(names('BERNER', 'gsw')[0]).toBe('Berner Sennenhund');
    expect(names('levrier', 'fr').length).toBeGreaterThan(3);
  });

  it('unbekannter Text → keine Vorschläge (Freitext bleibt möglich)', () => {
    expect(searchBreeds('Hofhund vom Nachbarn', 'de')).toEqual([]);
  });
});

describe('resolveBreedId (gespeicherter Freitext)', () => {
  it('erkennt Namen in allen Sprachen und Kurzformen', () => {
    expect(resolveBreedId('Deutscher Schäferhund')).toBe('fci-166');
    expect(resolveBreedId('  deutscher schaeferhund ')).toBeNull(); // «ae» ist kein bekannter Begriff → kein Raten
    expect(resolveBreedId('deutscher schäferhund')).toBe('fci-166');
    expect(resolveBreedId('Berger allemand')).toBe('fci-166');
    expect(resolveBreedId('Pastore tedesco')).toBe('fci-166');
    expect(resolveBreedId('Malinois')).toBe('fci-15-malinois'); // häufiger Freitext
    expect(resolveBreedId('Malinois (Belgischer Schäferhund)')).toBe('fci-15-malinois');
    expect(resolveBreedId('Mischling')).toBe(MIXED_BREED_ID);
    expect(resolveBreedId('Labradoodle')).toBe('mix-labradoodle');
  });

  it('rät nicht bei eigenem Text', () => {
    expect(resolveBreedId('Schäferhund-Mix')).toBeNull();
    expect(resolveBreedId('')).toBeNull();
    expect(resolveBreedId(null)).toBeNull();
  });
});

describe('suggestedAdultSizeClass', () => {
  it('nutzt die Grenzen der Welpenkurve', () => {
    expect(sizeClassForAdultWeight(3)).toBe('xs');
    expect(sizeClassForAdultWeight(6.5)).toBe('s');
    expect(sizeClassForAdultWeight(9)).toBe('m');
    expect(sizeClassForAdultWeight(15)).toBe('l');
    expect(sizeClassForAdultWeight(30)).toBe('xl');
    expect(sizeClassForAdultWeight(40)).toBe('xxl');
  });

  it('nach Geschlecht aus dem Standard', () => {
    expect(suggestedAdultSizeClass('fci-166', 'male')).toBe('xl'); // 30–40 → 35
    expect(suggestedAdultSizeClass('fci-166', 'female')).toBe('l'); // 22–32 → 27
    expect(suggestedAdultSizeClass('fci-166', null)).toBe('xl'); // Mittel 31
    expect(suggestedAdultSizeClass('fci-218', 'female')).toBe('xs');
    expect(suggestedAdultSizeClass('fci-147', 'male')).toBe('xxl');
    expect(suggestedAdultSizeClass('fci-15-malinois', 'male')).toBe('l');
    expect(suggestedAdultSizeClass('fci-328', 'male')).toBe('xxl'); // «mindestens 50 kg»
  });

  it('kein Vorschlag bei Mischling, Mischungen, Rassen ohne Gewicht oder fehlender Angabe', () => {
    expect(suggestedAdultSizeClass(MIXED_BREED_ID, 'male')).toBeNull();
    expect(suggestedAdultSizeClass('mix-labradoodle', 'female')).toBeNull();
    expect(suggestedAdultSizeClass('fci-122', 'male')).toBeNull();
    expect(suggestedAdultSizeClass('fci-3', 'female')).toBeNull(); // Standard nennt nur Rüden
    expect(suggestedAdultSizeClass(null, null)).toBeNull();
  });

  it('direkt aus dogs.breed (Freitext)', () => {
    expect(suggestedAdultSizeClassForBreedText('Berger allemand', 'female')).toBe('l');
    expect(suggestedAdultSizeClassForBreedText('Mischling', 'female')).toBeNull();
    expect(suggestedAdultSizeClassForBreedText('irgendwas', 'female')).toBeNull();
  });

  it('Anzeigename gsw = de', () => {
    expect(breedDisplayName(getBreed('fci-45')!, 'gsw')).toBe('Berner Sennenhund');
  });
});
