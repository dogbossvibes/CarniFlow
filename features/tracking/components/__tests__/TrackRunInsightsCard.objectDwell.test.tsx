// Laufauswertung «Winkel und Bögen»: Zusatz «Gegenstand am Winkel · N s Verweisen nicht gezählt»
// unter der bereinigten Zeit; ohne Verweilfeld (Altformat) bleibt die Zeile wie bisher.
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { TrackRunInsightsCard } from '@/features/tracking/components/TrackRunInsightsCard';
import type { AngleInsight, RunInsights } from '@/features/tracking/insights/runInsights';
import i18n from '@/i18n/config';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));

const angle = (over: Partial<AngleInsight> = {}): AngleInsight => ({
  index: 1, atM: 50, side: 'links', sharp: false, quality: 'checked', overshootM: null, settleSec: 3,
  objectDwellSec: null, ...over,
});
const insights = (angles: AngleInsight[]): RunInsights => ({
  verdict: { level: 'solid', strengths: [], tips: [{ key: 'tip.nextStep' }] },
  angles, arcs: [], elementsClean: 0, elementsTotal: angles.length,
  findRate: null, pace: null, elevation: null,
} as unknown as RunInsights);

type Rendered = any;
const render = (data: RunInsights): Rendered => {
  let r: Rendered = null;
  act(() => { r = TestRenderer.create(<TrackRunInsightsCard insights={data} />); });
  return r;
};
const texts = (r: Rendered) => r.root.findAllByType('Text' as never).map((n: Rendered) => [].concat(n.props.children).join('')).join('|');
const dwellRows = (r: Rendered) => r.root.findAll((n: Rendered) => n.props.testID === 'run-insights-object-dwell' && typeof n.type === 'string');

describe('TrackRunInsightsCard – Gegenstand am Winkel', () => {
  beforeAll(async () => { await i18n.changeLanguage('de-CH'); });

  it('zeigt bereinigte Zeit, Zusatz und Badge aus der bereinigten Zeit', () => {
    const r = render(insights([angle({ objectDwellSec: 99 })]));
    const all = texts(r);
    expect(all).toContain('nach 3 s wieder auf der Linie');
    expect(all).toContain('Gegenstand am Winkel · 99 s Verweisen nicht gezählt');
    expect(all).toContain('Kurz kontrolliert');
    expect(all).not.toContain('Lange gesucht');
    expect(dwellRows(r).length).toBeGreaterThan(0);
  });

  it('zeigt den Zusatz auch bei sauberem Winkel', () => {
    const r = render(insights([angle({ quality: 'clean', settleSec: 1, objectDwellSec: 40 })]));
    expect(texts(r)).toContain('Gegenstand am Winkel · 40 s Verweisen nicht gezählt');
  });

  it('ohne Verweilfeld (gespeicherte Auswertung) kein Zusatz', () => {
    const r = render(insights([angle()]));
    expect(texts(r)).not.toContain('Gegenstand am Winkel');
    expect(dwellRows(r)).toHaveLength(0);
  });
});
