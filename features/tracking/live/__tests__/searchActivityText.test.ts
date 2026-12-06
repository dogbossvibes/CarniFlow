import { searchActivityText } from '../useSearchLiveActivity';
import { trackLiveResources, type TrackLiveKey } from '../i18n';

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
jest.mock('@/features/training-groups/registerResources', () => ({ registerGroupResources: jest.fn() }));
jest.mock('../searchLiveActivity', () => ({}));

const de = trackLiveResources.de as Record<string, string>;
const t = (key: TrackLiveKey, params?: Record<string, string | number>) =>
  de[key].replace(/\{(\w+)\}/g, (_m, k: string) => String(params?.[k] ?? ''));

describe('searchActivityText', () => {
  it('mit Fährtenlänge: Fortschritt, Gegenstände und Zeit', () => {
    expect(searchActivityText(t, { dogName: 'Malu', currentM: 186.4, totalM: 300, distanceM: 192, found: 1, objects: 2, elapsedS: 845 }))
      .toEqual({ title: '🐾 Malu sucht', subtitle: '186 / 300 m · Gegenstände 1/2 · 14:05' });
  });
  it('ohne Fährtenlänge (z. B. Blindsuche): gelaufene Distanz', () => {
    expect(searchActivityText(t, { dogName: null, currentM: null, totalM: null, distanceM: 92.6, found: 0, objects: 3, elapsedS: 61 }))
      .toEqual({ title: '🐾 Absuche läuft', subtitle: '93 m · Gegenstände 0/3 · 01:01' });
  });
  it('alle Sprachen haben dieselben Schlüssel', () => {
    const keys = Object.keys(trackLiveResources.de).sort();
    for (const lang of Object.values(trackLiveResources)) expect(Object.keys(lang).sort()).toEqual(keys);
  });
});
