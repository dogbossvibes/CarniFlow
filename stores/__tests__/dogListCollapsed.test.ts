import { isCollapsed, keyForUser, parseChoice } from '@/stores/dogListCollapsed';

describe('dogListCollapsed – gemerkte Wahl «Deine Hunde»', () => {
  test('Schlüssel pro Konto, ohne Konto „anon“', () => {
    expect(keyForUser('u-1')).toBe('training_dog_list_collapsed:u-1');
    expect(keyForUser(null)).toBe('training_dog_list_collapsed:anon');
    expect(keyForUser(undefined)).toBe('training_dog_list_collapsed:anon');
  });

  test('nur gültige Werte; fehlend/kaputt → keine Wahl', () => {
    expect(parseChoice('collapsed')).toBe('collapsed');
    expect(parseChoice('expanded')).toBe('expanded');
    for (const raw of [null, undefined, '', 'true', '{"x":1}', 1, {}]) expect(parseChoice(raw)).toBeNull();
  });

  test('Standard: ab zwei Hunden eingeklappt; ein Hund immer ausgeklappt', () => {
    expect(isCollapsed(null, 2)).toBe(true);
    expect(isCollapsed(null, 7)).toBe(true);
    expect(isCollapsed('expanded', 3)).toBe(false);
    expect(isCollapsed('collapsed', 3)).toBe(true);
    expect(isCollapsed(null, 1)).toBe(false);
    expect(isCollapsed('collapsed', 1)).toBe(false);
    expect(isCollapsed(null, 0)).toBe(false);
  });
});
