import { rateMantrailHour, rateMantrailWeather, rateTrainingHour, rateTrainingWeather } from '../trainingModel';
import { doesMantrailing, doesTracking } from '../trackingDogs';
import { daylightLeftToday, rateHour, type WeatherHour } from '../model';

const H = 3_600_000;
const base: WeatherHour = {
  timeMs: Date.UTC(2026, 3, 15, 8), temperature: 14, humidity: 70, windSpeed: 8, windGust: 15,
  cloudCover: 70, uvIndex: 2, precipitation: 0, thunderProbability: null, symbol: 'cloudy',
};
const day = { localHour: 10, daylight: true };
const keys = (h: Partial<WeatherHour>, ctx = day) => rateTrainingHour({ ...base, ...h }, ctx).reasons.map(r => r.key);

describe('Trainingswetter: Stunde', () => {
  it('mild und trocken → gut, mit hilfreichen Gründen', () => {
    const r = rateTrainingHour(base, day);
    expect(r.level).toBe('good');
    expect(r.reasons.map(x => x.key)).toEqual(expect.arrayContaining(['tMild', 'tDry']));
  });
  it('Hitze, Gewitter und Sturm sind hart', () => {
    expect(rateTrainingHour({ ...base, temperature: 30 }, day).level).toBe('hard');
    expect(rateTrainingHour({ ...base, symbol: 'rainandthunder' }, day).level).toBe('hard');
    expect(rateTrainingHour({ ...base, windGust: 70 }, day).level).toBe('hard');
  });
  it('warm mit Mittagssonne: Pfoten-Hinweis, mittel', () => {
    const r = rateTrainingHour({ ...base, temperature: 26, cloudCover: 10, uvIndex: 7 }, { localHour: 13, daylight: true });
    expect(r.reasons.map(x => x.key)).toEqual(expect.arrayContaining(['tWarm', 'tHotPaws', 'tSun']));
    expect(r.level).toBe('hard'); // 2 + 1 + 1 Punkte
    expect(rateTrainingHour({ ...base, temperature: 23 }, day).level).toBe('good');
  });
  it('Wind stört das Training weniger als die Fährte', () => {
    expect(rateTrainingHour({ ...base, windSpeed: 25, windGust: 40 }, day).level).toBe('good');
    expect(keys({ windSpeed: 45 })).toContain('tWind');
  });
  it('fehlende Werte zählen nicht', () => {
    const r = rateTrainingHour({ ...base, temperature: null, precipitation: null, windSpeed: null, windGust: null, uvIndex: null, cloudCover: null }, day);
    expect(r.level).toBe('good');
    expect(r.reasons).toEqual([]);
  });
  it('Regen: leicht → mittel erst zusammen mit anderem', () => {
    expect(keys({ precipitation: 2 })).toContain('tRain');
    expect(rateTrainingHour({ ...base, precipitation: 6 }, day).level).toBe('medium');
  });
});

describe('Trainingswetter: Gesamt', () => {
  const now = Date.UTC(2026, 3, 15, 6, 10); // 08:10 MESZ
  const hours = Array.from({ length: 72 }, (_, i) => ({ ...base, timeMs: Date.UTC(2026, 3, 15, 6) + i * H }));
  it('liefert jetzt, Fenster und Tage', () => {
    const r = rateTrainingWeather(hours, now, { lat: 46.95, lng: 7.44 }, 120);
    expect(r?.level).toBe('good');
    expect(r?.bestWindow?.startsNow).toBe(true);
    expect(r?.days.map(d => d.offset)).toEqual([0, 1, 2]);
  });
  it('ohne Daten für jetzt → null', () => {
    expect(rateTrainingWeather(hours.slice(5), now, { lat: 46.95, lng: 7.44 }, 120)).toBeNull();
  });
});

describe('Fährten-Teil nur bei Fährtenhunden', () => {
  const now = Date.UTC(2026, 10, 28);
  it('Profil-Sparte oder Titel', () => {
    expect(doesTracking([{ discipline: 'IGP', titles: null }], [], now)).toBe(true);
    expect(doesTracking([{ discipline: null, titles: ['FH 2'] }], [], now)).toBe(true);
    expect(doesTracking([{ discipline: 'Obedience', titles: ['BH'] }], [], now)).toBe(false);
  });
  it('Fährte oder Fährten-Übung in den letzten 90 Tagen', () => {
    expect(doesTracking([], [{ source: 'track', session_date: '2026-11-01' }], now)).toBe(true);
    expect(doesTracking([], [{ source: 'session', session_date: '2026-11-20', exercises: [{ discipline: 'Fährte' }] }], now)).toBe(true);
    expect(doesTracking([], [{ source: 'track', session_date: '2026-05-01' }], now)).toBe(false);
    expect(doesTracking([], [{ source: 'session', session_date: 'kaputt' }], now)).toBe(false);
  });
});

describe('Mantrailing: eigene Regeln', () => {
  const ctx = { localHour: 9, daylight: true };
  const mk = (h: Partial<WeatherHour>, c = ctx) => rateMantrailHour({ ...base, ...h }, c);
  it('mittlerer Wind ist normal, nicht schwierig (anders als Fährte)', () => {
    const r = mk({ windSpeed: 18 });
    expect(r.level).toBe('good');
    expect(r.reasons.map(x => x.key)).toContain('mWindDrift');
    expect(rateHour({ ...base, windSpeed: 25 }, { recentRainMm: null, localHour: 9, daylight: true }).level).not.toBe('good');
    expect(mk({ windSpeed: 35 }).reasons.map(x => x.key)).toContain('mWindStrong');
  });
  it('leichter Regen und feuchte Luft helfen, starker Regen wäscht aus', () => {
    expect(mk({ precipitation: 0.5, humidity: 85 }).reasons.map(x => x.key)).toEqual(expect.arrayContaining(['mDrizzle', 'mHumid']));
    expect(mk({ precipitation: 6 }).reasons.map(x => x.key)).toContain('mHeavyRain');
  });
  it('Mittagssonne und warmer Asphalt erschweren, Morgen ist besser', () => {
    const noon = mk({ temperature: 23, cloudCover: 10 }, { localHour: 13, daylight: true });
    expect(noon.reasons.map(x => x.key)).toEqual(expect.arrayContaining(['mWarm', 'mHotAsphalt', 'mThermal']));
    expect(noon.level).toBe('medium');
    expect(mk({ temperature: 12, cloudCover: 10 }, { localHour: 8, daylight: true }).level).toBe('good');
  });
  it('Hitze und Gewitter bleiben hart', () => {
    expect(mk({ temperature: 30 }).level).toBe('hard');
    expect(mk({ thunderProbability: 50 }).level).toBe('hard');
  });
  it('Gesamtbewertung liefert Stunden und Tage', () => {
    const now = Date.UTC(2026, 3, 15, 6, 10);
    const hours = Array.from({ length: 72 }, (_, i) => ({ ...base, timeMs: Date.UTC(2026, 3, 15, 6) + i * H }));
    const r = rateMantrailWeather(hours, now, { lat: 46.95, lng: 7.44 }, 120);
    expect(r?.hours).toHaveLength(12);
    expect(r?.days.length).toBe(3);
  });
  it('Mantrailing-Hund erkennen', () => {
    const now = Date.UTC(2026, 10, 28);
    expect(doesMantrailing([{ discipline: 'Mantrailing', titles: null }], [], now)).toBe(true);
    expect(doesMantrailing([], [{ source: 'session', session_date: '2026-11-20', exercises: [{ discipline: 'Mantrailing' }] }], now)).toBe(true);
    expect(doesMantrailing([{ discipline: 'IGP', titles: ['FH 2'] }], [], now)).toBe(false);
    expect(doesTracking([{ discipline: 'Mantrailing', titles: null }], [], now)).toBe(false);
  });
});

describe('daylightLeftToday', () => {

  // 28.11.2026 00:00 UTC; Ortszeit MEZ (+60 min)
  const base = Date.UTC(2026, 10, 28, 0, 0);
  const hourAt = (localHour: number, daylight: boolean) => ({ timeMs: base + (localHour - 1) * H, daylight });

  it('am Abend: kein Tageslicht mehr heute, auch wenn morgen früh hell wird', () => {
    const hours = [21, 22, 23, 24, 25, 32, 33].map(h => hourAt(h, h >= 32));
    expect(daylightLeftToday(hours, 60)).toBe(false);
  });

  it('am Nachmittag: noch Tageslicht heute', () => {
    expect(daylightLeftToday([hourAt(15, true), hourAt(16, true), hourAt(17, false)], 60)).toBe(true);
  });

  it('vor Sonnenaufgang: Tageslicht folgt heute noch', () => {
    expect(daylightLeftToday([hourAt(5, false), hourAt(6, false), hourAt(8, true)], 60)).toBe(true);
  });

  it('ohne Stunden: alter Text bleibt', () => {
    expect(daylightLeftToday([], 60)).toBe(true);
  });
});
