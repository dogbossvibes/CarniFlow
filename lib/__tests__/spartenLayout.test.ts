import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  EMPTY_LAYOUT, hideKey, layoutKey, loadLayout, moveKey, orderKeys, parseLayout, saveLayout, showKey, visibleKeys,
} from '@/lib/spartenLayout';

const ALL = ['faehrte', 'unterordnung', 'schutzdienst', 'agility', 'eigene'];

describe('spartenLayout – reine Logik', () => {
  it('ohne gespeicherten Wert gilt die Standard-Reihenfolge', () => {
    expect(visibleKeys(ALL, EMPTY_LAYOUT)).toEqual(ALL);
  });

  it('kaputte oder fremde Werte führen nie zu Fehlern, nur zur Standard-Reihenfolge', () => {
    expect(parseLayout('{kaputt')).toEqual(EMPTY_LAYOUT);
    expect(parseLayout(JSON.stringify({ order: 'x', hidden: [1, 'agility', 'agility'] }))).toEqual({ order: [], hidden: ['agility'] });
    expect(parseLayout(null)).toEqual(EMPTY_LAYOUT);
  });

  it('neue Sparten erscheinen hinter den gespeicherten, unbekannte werden ignoriert', () => {
    const layout = { order: ['agility', 'gibtsnicht', 'faehrte'], hidden: [] };
    expect(orderKeys(ALL, layout)).toEqual(['agility', 'faehrte', 'unterordnung', 'schutzdienst', 'eigene']);
  });

  it('verschieben ändert nur die Reihenfolge', () => {
    const next = moveKey(ALL, EMPTY_LAYOUT, 'agility', 0);
    expect(visibleKeys(ALL, next)).toEqual(['agility', 'faehrte', 'unterordnung', 'schutzdienst', 'eigene']);
    const back = moveKey(ALL, next, 'agility', 99);
    expect(visibleKeys(ALL, back)).toEqual(['faehrte', 'unterordnung', 'schutzdienst', 'eigene', 'agility']);
  });

  it('ausgeblendete Sparten behalten ihren Platz beim Verschieben anderer', () => {
    const hidden = hideKey(EMPTY_LAYOUT, 'unterordnung');
    const moved = moveKey(ALL, hidden, 'agility', 0);
    expect(visibleKeys(ALL, moved)).toEqual(['agility', 'faehrte', 'schutzdienst', 'eigene']);
    // Wieder eingeblendet steht sie auf ihrem alten Platz (2. Stelle).
    expect(visibleKeys(ALL, showKey(moved, 'unterordnung'))).toEqual(['agility', 'unterordnung', 'faehrte', 'schutzdienst', 'eigene']);
  });

  it('gespeicherte, gerade nicht verfügbare Sparten gehen beim Verschieben nicht verloren', () => {
    const layout = { order: ['mantrailing', 'faehrte', 'agility'], hidden: [] };
    const next = moveKey(ALL, layout, 'agility', 0);
    expect(next.order).toContain('mantrailing');
  });

  it('ausblenden und einblenden sind umkehrbar', () => {
    const h = hideKey(hideKey(EMPTY_LAYOUT, 'agility'), 'agility');
    expect(h.hidden).toEqual(['agility']);
    expect(visibleKeys(ALL, h)).not.toContain('agility');
    expect(showKey(h, 'agility').hidden).toEqual([]);
  });
});

describe('spartenLayout – Speicher je Benutzerkonto', () => {
  beforeEach(async () => { await AsyncStorage.clear(); });

  it('speichert und lädt je Konto getrennt', async () => {
    await saveLayout('u1', { order: ['agility'], hidden: ['eigene'] });
    expect(await loadLayout('u1')).toEqual({ order: ['agility'], hidden: ['eigene'] });
    expect(await loadLayout('u2')).toEqual(EMPTY_LAYOUT);
    expect(await AsyncStorage.getItem(layoutKey('u1'))).not.toBeNull();
  });
});
