import { isSpartenCollapsed, spartenKeyForUser } from '@/stores/spartenCollapsed';

describe('spartenCollapsed – gemerkte Wahl «Meine Sparten»', () => {
  test('Schlüssel pro Konto, ohne Konto „anon“, getrennt von «Deine Hunde»', () => {
    expect(spartenKeyForUser('u-1')).toBe('profile_sparten_collapsed:u-1');
    expect(spartenKeyForUser(null)).toBe('profile_sparten_collapsed:anon');
    expect(spartenKeyForUser(undefined)).toBe('profile_sparten_collapsed:anon');
  });

  test('Standard: mit aktiven Sparten eingeklappt, ohne immer offen', () => {
    expect(isSpartenCollapsed(null, 1)).toBe(true);
    expect(isSpartenCollapsed(null, 5)).toBe(true);
    expect(isSpartenCollapsed('collapsed', 5)).toBe(true);
    expect(isSpartenCollapsed('expanded', 5)).toBe(false);
    expect(isSpartenCollapsed(null, 0)).toBe(false);
    expect(isSpartenCollapsed('collapsed', 0)).toBe(false);
  });
});
