import { suggestedAdultSizeClassForBreedText } from '@/features/dogs/breeds';
import { hasPuppyCurve, PUPPY_SIZE_RANGES } from '@/features/dogs/puppyGrowth';

// Vorauswahl der Endgrösse im Blatt der Welpenkurve: Vorschlag aus dem Rassestandard (#588).
describe('Endgrössen-Vorschlag für die Welpenkurve', () => {
  it('liefert nur Klassen, die das Blatt kennt, oder null', () => {
    for (const text of ['Malinois', 'Chihuahua', 'Deutscher Schäferhund', 'Labrador Retriever', 'Mischling', '', null, 'irgendwas']) {
      for (const sex of ['male', 'female', null] as const) {
        const size = suggestedAdultSizeClassForBreedText(text, sex);
        expect(size === null || size in PUPPY_SIZE_RANGES).toBe(true);
      }
    }
  });
  it('Mischling und unbekannter Text ergeben keinen Vorschlag', () => {
    expect(suggestedAdultSizeClassForBreedText('Mischling', 'female')).toBeNull();
    expect(suggestedAdultSizeClassForBreedText('irgendwas', null)).toBeNull();
  });
  it('kleine Rasse ergibt eine Klasse mit Kurve', () => {
    const size = suggestedAdultSizeClassForBreedText('Chihuahua', null);
    expect(size).toBe('xs');
    expect(hasPuppyCurve(size)).toBe(true);
  });
});
