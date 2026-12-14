import { rateMantrailHour, rateMantrailWeather, ratePullHour, ratePullWeather, rateTrainingHour, rateTrainingWeather } from '../trainingModel';
import { sectionHint } from '../components';
import { weatherSports } from '../weatherSports';
import { parseLastSparten, pickWeatherSports } from '../lastSparten';
import { heatLevel } from '@/features/zughund/model';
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

describe('Sparten-Teile nach «Meine Sparten»', () => {
  it('nur eingeschaltete Sparten, feste Reihenfolge', () => {
    expect(weatherSports(['Unterordnung', 'Agility'])).toEqual([]);
    expect(weatherSports(['Fährte'])).toEqual(['track']);
    expect(weatherSports(['Zughundesport', 'Mantrailing', 'Fährte'])).toEqual(['track', 'mantrail', 'pull']);
    expect(weatherSports(['Zughundesport'])).toEqual(['pull']);
  });
  it('IGP zählt als Fährte (Entscheid 13.12.2026)', () => {
    expect(weatherSports(['IGP'])).toEqual(['track']);
  });
  it('noch nie gewählt → Standard der App (enthält Fährte), leere Wahl → nichts', () => {
    expect(weatherSports(null)).toEqual(['track']);
    expect(weatherSports(undefined)).toEqual(['track']);
    expect(weatherSports([])).toEqual([]);
  });
});

describe('Zughundesport: IFSS-Hitzeampel', () => {
  const mk = (h: Partial<WeatherHour>) => ratePullHour({ ...base, ...h }, day);
  const LEVEL = { good: 'good', caution: 'medium', hot: 'hard' } as const;
  it('dieselbe Ampel wie beim Zughund-Start (übrige Klassen)', () => {
    for (const temperature of [-5, 10, 15.4, 16, 18, 21.6, 22, 25, 30]) {
      for (const humidity of [50, 85, 95]) {
        const want = heatLevel(temperature, humidity, 'bikejoring');
        expect(mk({ temperature, humidity }).level).toBe(LEVEL[want!]);
      }
    }
  });
  it('Grenzen 16 und 22 °C, Gründe', () => {
    expect(mk({ temperature: 15, humidity: 60 }).reasons.map(r => r.key)).toEqual(['pCool']);
    expect(mk({ temperature: 17, humidity: 60 }).reasons.map(r => r.key)).toEqual(['pWarm']);
    expect(mk({ temperature: 17, humidity: 60 }).level).toBe('medium');
    expect(mk({ temperature: 22, humidity: 60 }).level).toBe('hard');
    expect(mk({ temperature: 22, humidity: 60 }).reasons.map(r => r.key)).toContain('pHot');
  });
  it('schwüle Luft eine Stufe strenger, mit Grund', () => {
    const r = mk({ temperature: 14, humidity: 90 });
    expect(r.level).toBe('medium');
    expect(r.reasons.map(x => x.key)).toEqual(['pWarm', 'pHumid']);
    expect(mk({ temperature: 5, humidity: 95 }).level).toBe('good');
  });
  it('Gewitter und Sturm hart, fehlende Temperatur bleibt unbekannt', () => {
    expect(mk({ thunderProbability: 50 }).level).toBe('hard');
    expect(mk({ windGust: 70 }).level).toBe('hard');
    const r = mk({ temperature: null });
    expect(r.level).toBe('good');
    expect(r.reasons).toEqual([]);
  });
  it('Gesamtbewertung: kühles Fenster am Morgen', () => {
    const now = Date.UTC(2026, 5, 15, 5, 10); // 07:10 Ortszeit (UTC+2)
    const hours = Array.from({ length: 72 }, (_, i) => {
      const local = (7 + i) % 24;
      return { ...base, humidity: 60, timeMs: Date.UTC(2026, 5, 15, 5) + i * H, temperature: local >= 11 && local < 20 ? 19 : 12 };
    });
    const r = ratePullWeather(hours, now, { lat: 46.95, lng: 7.44 }, 120);
    expect(r?.level).toBe('good');
    expect(r?.bestWindow?.startsNow).toBe(true);
    expect(new Date((r!.bestWindow!.endMs) + 120 * 60_000).getUTCHours()).toBe(11);
    expect(r?.hours).toHaveLength(12);
  });
  it('ohne Temperatur für die laufende Stunde gibt es keine Aussage (kein grünes «Gut»)', () => {
    const now = Date.UTC(2026, 5, 15, 5, 10);
    const hours = Array.from({ length: 24 }, (_, i) => ({ ...base, humidity: 60, timeMs: Date.UTC(2026, 5, 15, 5) + i * H, temperature: i === 0 ? null : 12 }));
    expect(ratePullWeather(hours, now, { lat: 46.95, lng: 7.44 }, 120)).toBeNull();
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

describe('Wetter-Karte: Sparten-Teile auf der Startseite', () => {
  it('zeigt keine Teile, solange das Profil lädt', () => {
    expect(pickWeatherSports(false, undefined, true, 'pending')).toEqual([]);
    expect(pickWeatherSports(true, ['Fährte'], true, undefined)).toEqual([]);
  });
  it('nimmt die gewählten Sparten, sobald das Profil da ist', () => {
    expect(pickWeatherSports(true, ['Mantrailing'], false, ['Fährte'])).toEqual(['mantrail']);
    expect(pickWeatherSports(true, [], false, ['Fährte'])).toEqual([]);
    expect(pickWeatherSports(true, null, false, undefined)).toEqual(['track']);
  });
  it('ohne ladbares Profil: die zuletzt gemerkte Wahl, auch wenn sie leer ist', () => {
    expect(pickWeatherSports(false, undefined, false, ['Mantrailing', 'Zughundesport'])).toEqual(['mantrail', 'pull']);
    expect(pickWeatherSports(false, undefined, false, [])).toEqual([]);
    expect(pickWeatherSports(false, undefined, false, null)).toEqual(['track']);
  });
  it('ohne ladbares Profil und ohne gemerkte Wahl: der Standard; solange noch gelesen wird: nichts', () => {
    expect(pickWeatherSports(false, undefined, false, undefined)).toEqual(['track']);
    expect(pickWeatherSports(false, undefined, false, 'pending')).toEqual([]);
  });
  it('liest die gemerkte Wahl robust', () => {
    expect(parseLastSparten(null)).toBeUndefined();
    expect(parseLastSparten('kaputt')).toBeUndefined();
    expect(parseLastSparten('{"a":1}')).toBeUndefined();
    expect(parseLastSparten('[1,2]')).toBeUndefined();
    expect(parseLastSparten('null')).toBeNull();
    expect(parseLastSparten('["Fährte","IGP"]')).toEqual(['Fährte', 'IGP']);
  });
});

describe('Wetter-Karte: Zeithinweis in der eingeklappten Zeile', () => {
  // Zeiten lokal bauen, damit der Test in jeder Zeitzone gleich läuft.
  const at = (day: number, h: number) => new Date(2026, 11, day, h).getTime();
  const tt = (k: string, v: Record<string, string> = {}) => `${k}(${Object.values(v).join(',')})`;
  const win = (s: number, e: number, level: 'good' | 'medium' | 'hard', startsNow = false) => ({ startMs: s, endMs: e, level, startsNow });
  const r = (bestWindow: ReturnType<typeof win> | null, days: { offset: number; bestWindow: ReturnType<typeof win> | null }[] = []) =>
    ({ level: 'good', reasons: [], hours: [], bestWindow, days: days.map(d => ({ ...d, dayStartMs: 0, level: 'good', reasons: [], hours: [] })) }) as never;
  const now = at(14, 13);
  it('jetzt bis …, später heute ab …', () => {
    expect(sectionHint(tt, r(win(now, at(14, 17), 'good', true)), now)).toBe('hintUntil(17:00)');
    expect(sectionHint(tt, r(win(at(14, 19), at(14, 21), 'medium')), now)).toBe('hintFrom(19:00)');
  });
  it('nur schwierig heute → nächster Tag mit Fenster', () => {
    expect(sectionHint(tt, r(win(now, at(14, 17), 'hard', true), [{ offset: 1, bestWindow: win(at(15, 6), at(15, 10), 'good') }]), now))
      .toBe('hintDayFrom(day.1(),06:00)');
  });
  it('kein brauchbares Fenster → kein Hinweis', () => {
    expect(sectionHint(tt, r(win(now, at(14, 17), 'hard', true)), now)).toBeNull();
    expect(sectionHint(tt, r(null), now)).toBeNull();
  });
});
