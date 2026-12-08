
import { searchLiveContent } from '../useSearchLiveActivity';
import { layLiveContent } from '@/features/tracking/native/faehrteLiveActivity';
import { trackLiveResources, type TrackLiveKey } from '../i18n';

const t = (key: TrackLiveKey, p?: Record<string, string | number>) =>
  trackLiveResources.de[key].replace(/\{(\w+)\}/g, (_, k) => String(p?.[k] ?? ''));

describe('grosse Live-Anzeige Fährte', () => {
  it('Suche mit Gesamtlänge: Balken und Gegenstände', () => {
    const c = searchLiveContent(t, { dogName: 'Skadi', currentM: 312.4, totalM: 800, distanceM: 330, found: 1, objects: 3, elapsedS: 400 });
    expect(c).toMatchObject({ title: 'Skadi sucht', value: '312', unit: 'm', side: 'Gegenstände 1/3', progressStart: 'Ansatz', progressEnd: '800 m', chip: '312 m' });
    expect(c.progress).toBeCloseTo(0.39, 2);
  });
  it('Suche ohne Gesamtlänge: kein Balken', () => {
    const c = searchLiveContent(t, { dogName: null, currentM: null, totalM: null, distanceM: 55, found: 0, objects: 0, elapsedS: 10 });
    expect(c).toMatchObject({ title: 'Absuche', value: '55', progress: -1, side: '' });
  });
  it('Legen', () => {
    const c = layLiveContent({ elapsedS: 65, distanceM: 123.6, paused: true });
    expect(c).toMatchObject({ value: '124', unit: 'm', paused: true, elapsedText: '01:05', progress: -1 });
    expect(typeof c.title).toBe('string');
  });
});
