jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

import {
  DEFAULT_HOME_CONFIG,
  moveVisibleWidget,
  moveVisibleWidgetTo,
  restoreWidgetAtEnd,
  sanitizeHomeScreenConfig,
  setWidgetVisible,
  visibleWidgets,
  type HomeScreenConfig,
} from '../homeScreenConfig';

// Startseite bearbeiten (Variante A, 12.12.2026): Ziehen, Pfeile, Ausblenden,
// «+ Karte hinzufügen». Nur Reihenfolge/Sichtbarkeit, keine Daten.

const cfg = (order: HomeScreenConfig['widgetOrder'], hidden: HomeScreenConfig['hiddenWidgets'] = []): HomeScreenConfig =>
  ({ ...DEFAULT_HOME_CONFIG, widgetOrder: order, hiddenWidgets: hidden });

describe('Läufigkeit und Betreuung als Widgets', () => {
  it('neue Nutzer:innen: beide ganz oben (nur Gassi steht darüber), wie bisher fest eingebaut', () => {
    expect(DEFAULT_HOME_CONFIG.widgetOrder.slice(0, 3)).toEqual(['gassi', 'heat', 'caring']);
    expect(visibleWidgets(DEFAULT_HOME_CONFIG).slice(0, 4)).toEqual(['gassi', 'heat', 'caring', 'connect']);
  });

  it('bestehende gespeicherte Anordnung: beide einmalig oben ergänzt, eigene Reihenfolge bleibt', () => {
    const old = { ...DEFAULT_HOME_CONFIG, widgetOrder: ['dogs', 'connect', 'week', 'club', 'trainings', 'track_weather', 'smart_analysis', 'quick_actions', 'recent_sessions', 'badges', 'dog_backpack'], hiddenWidgets: ['week'] };
    const out = sanitizeHomeScreenConfig(old);
    // Gassi kommt einmalig ganz oben dazu, «Als Nächstes» (due) nach Betreuung, aber ausgeblendet.
    expect(out.widgetOrder).toEqual(['gassi', 'heat', 'caring', 'due', ...old.widgetOrder]);
    expect(out.hiddenWidgets).toEqual(['week', 'due']);
  });

  it('einmal verschoben oder ausgeblendet bleibt es so (kein erneutes Einsetzen)', () => {
    const start = sanitizeHomeScreenConfig(null);
    const moved = moveVisibleWidgetTo(start, 'heat', 5);
    const again = sanitizeHomeScreenConfig(JSON.parse(JSON.stringify(moved)));
    expect(visibleWidgets(again).indexOf('heat')).toBe(5);
    const hidden = sanitizeHomeScreenConfig(setWidgetVisible(start, 'caring', false));
    expect(visibleWidgets(hidden)).not.toContain('caring');
  });
});

describe('moveVisibleWidgetTo (Ziehen)', () => {
  it('verschiebt unter den sichtbaren, ausgeblendete behalten ihren Platz', () => {
    const c = cfg(['heat', 'caring', 'connect', 'club', 'week'], ['caring']);
    const out = moveVisibleWidgetTo(c, 'week', 0);
    expect(visibleWidgets(out)).toEqual(['week', 'heat', 'connect', 'club']);
    expect(out.widgetOrder[1]).toBe('caring');
    expect(out.hiddenWidgets).toEqual(['caring']);
  });

  it('klemmt das Ziel auf den gültigen Bereich und ändert sonst nichts', () => {
    const c = cfg(['heat', 'connect', 'club']);
    expect(visibleWidgets(moveVisibleWidgetTo(c, 'heat', 99))).toEqual(['connect', 'club', 'heat']);
    expect(visibleWidgets(moveVisibleWidgetTo(c, 'club', -5))).toEqual(['club', 'heat', 'connect']);
    expect(moveVisibleWidgetTo(c, 'connect', 1)).toBe(c);
  });

  it('ausgeblendete oder unbekannte Karten werden nicht verschoben', () => {
    const c = cfg(['heat', 'connect', 'club'], ['club']);
    expect(moveVisibleWidgetTo(c, 'club', 0)).toBe(c);
  });

  it('behält alle Karten (nichts geht verloren)', () => {
    const c = sanitizeHomeScreenConfig(null);
    const out = moveVisibleWidgetTo(c, 'dogs', 0);
    expect([...out.widgetOrder].sort()).toEqual([...c.widgetOrder].sort());
  });
});

describe('moveVisibleWidget (Pfeile, Bedienungshilfe)', () => {
  it('springt über ausgeblendete Karten', () => {
    const c = cfg(['heat', 'caring', 'connect'], ['caring']);
    expect(visibleWidgets(moveVisibleWidget(c, 'connect', -1))).toEqual(['connect', 'heat']);
    expect(visibleWidgets(moveVisibleWidget(c, 'heat', 1))).toEqual(['connect', 'heat']);
  });
  it('am Rand passiert nichts', () => {
    const c = cfg(['heat', 'connect']);
    expect(moveVisibleWidget(c, 'heat', -1)).toBe(c);
    expect(moveVisibleWidget(c, 'connect', 1)).toBe(c);
  });
});

describe('restoreWidgetAtEnd («+ Karte hinzufügen»)', () => {
  it('zeigt die Karte wieder und setzt sie ans Ende', () => {
    const c = cfg(['heat', 'badges', 'connect'], ['badges']);
    const out = restoreWidgetAtEnd(c, 'badges');
    expect(out.hiddenWidgets).toEqual([]);
    expect(visibleWidgets(out)).toEqual(['heat', 'connect', 'badges']);
  });
  it('sichtbare Karte bleibt unverändert', () => {
    const c = cfg(['heat', 'connect']);
    expect(restoreWidgetAtEnd(c, 'heat')).toBe(c);
  });
});
