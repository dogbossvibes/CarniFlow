import { isWideWidth, liveSidePanel, LIVE_SIDE_PANEL_WIDTH, splitIntoColumns, WIDE_MIN_WIDTH } from '../useWideLayout';

describe('useWideLayout – reine Hilfsfunktionen', () => {
  it('Handy bleibt schmal, ab 600 Punkten breit', () => {
    expect(isWideWidth(393)).toBe(false);
    expect(isWideWidth(599)).toBe(false);
    expect(isWideWidth(WIDE_MIN_WIDTH)).toBe(true);
    expect(isWideWidth(884)).toBe(true);
  });

  it('Werte-Spalte nur breit UND quer', () => {
    expect(liveSidePanel(393, 852)).toBeNull();      // Handy hoch
    expect(liveSidePanel(640, 500)).toBeNull();      // quer, aber Karte daneben zu schmal
    expect(liveSidePanel(700, 840)).toBeNull();      // Falthandy offen, hochkant
    expect(liveSidePanel(884, 700)).toEqual({ left: 884 - LIVE_SIDE_PANEL_WIDTH - 8, width: LIVE_SIDE_PANEL_WIDTH });
  });

  it('Spalten behalten die Reihenfolge', () => {
    expect(splitIntoColumns(['a', 'b', 'c', 'd', 'e'])).toEqual([['a', 'b', 'c'], ['d', 'e']]);
    expect(splitIntoColumns(['a'])).toEqual([['a'], []]);
    expect(splitIntoColumns([])).toEqual([[], []]);
  });
});
