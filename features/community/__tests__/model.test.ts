import { BADGES, type BadgeProgress } from '@/features/badges/model';
import {
  badgeSnapshot, DEFAULT_SETTINGS, isReportResult, messageExcerpt, parseProfileView, profileHasContent,
  sanitizeBadgeSnapshot, settingsFromRow, settingsToRow, sparteKeyOf,
} from '../model';
import { communityResources } from '../i18n';

const labels = { voice: 'Sprachnachricht', image: 'Bild', video: 'Video' };

describe('Community: Meldungen', () => {
  it('kennt nur die Antworten des Servers', () => {
    expect(isReportResult('ok')).toBe(true);
    expect(isReportResult('rate_limited')).toBe(true);
    expect(isReportResult('failed')).toBe(false);
    expect(isReportResult(null)).toBe(false);
  });

  it('Auszug zeigt bei Medien nur die Art, nie den Speicherpfad', () => {
    expect(messageExcerpt('voice', 'user/123/a.m4a', labels)).toBe('Sprachnachricht');
    expect(messageExcerpt('image', 'user/123/b.jpg', labels)).toBe('Bild');
    expect(messageExcerpt('text', '  Hallo\n  du  ', labels)).toBe('Hallo du');
    expect(messageExcerpt('text', 'x'.repeat(300), labels)).toHaveLength(140);
  });
});

describe('Community: Profil', () => {
  it('Standard: alles aus, auch ohne gespeicherte Zeile', () => {
    expect(settingsFromRow(null)).toEqual(DEFAULT_SETTINGS);
    expect(Object.values(DEFAULT_SETTINGS).every(v => v === false)).toBe(true);
    expect(settingsFromRow({ show_dogs: true, show_exams: 'yes' })).toEqual({ ...DEFAULT_SETTINGS, dogs: true });
  });

  it('Schalter werden 1:1 auf die Spalten abgebildet', () => {
    expect(settingsToRow({ ...DEFAULT_SETTINGS, badges: true })).toEqual({
      show_groups: false, show_sparten: false, show_dogs: false, show_badges: true, show_exams: false,
    });
  });

  it('Abzeichen-Momentaufnahme enthält nur erreichte Stufen ohne Fortschrittswerte', () => {
    const progress = BADGES.slice(0, 3).map((def, i) => ({
      def, value: 99, tier: i as 0 | 1 | 2, next: 5, ratio: 0.5,
    })) as BadgeProgress[];
    expect(badgeSnapshot(progress)).toEqual([
      { id: BADGES[1].id, tier: 1 }, { id: BADGES[2].id, tier: 2 },
    ]);
  });

  it('unbekannte oder kaputte Abzeichen werden verworfen', () => {
    expect(sanitizeBadgeSnapshot([{ id: 'streakWeeks', tier: 3 }, { id: 'hack', tier: 1 }, { id: 'places', tier: 7 }, null]))
      .toEqual([{ id: 'streakWeeks', tier: 3 }]);
    expect(sanitizeBadgeSnapshot('x')).toEqual([]);
  });

  it('liest die Serverantwort und unterscheidet aus (null) von leer ([])', () => {
    const p = parseProfileView({
      user_id: 'u1', name: 'Anna', username: 'anna', is_self: false,
      groups: ['KV Testdorf', 3], sparten: null,
      dogs: [{ name: 'Ronja', breed: 'Malinois', birth_year: 2022, discipline: 'Fährte' }, { breed: 'ohne Name' }],
      badges: [], badges_updated_at: null,
      exams: [{ type: 'FH 1', date: '2026-10-01', points: '92.00', max_points: 100, dog_name: 'Ronja', location: 'geheim' }],
    });
    expect(p).not.toBeNull();
    expect(p!.groups).toEqual(['KV Testdorf']);
    expect(p!.sparten).toBeNull();
    expect(p!.dogs).toEqual([{ name: 'Ronja', breed: 'Malinois', birthYear: 2022, discipline: 'Fährte' }]);
    expect(p!.badges).toEqual([]);
    expect(p!.exams![0]).toEqual({
      type: 'FH 1', date: '2026-10-01', level: null, points: 92, maxPoints: 100, rating: null, dogName: 'Ronja',
    });
    expect(Object.keys(p!.exams![0])).not.toContain('location');
    expect(profileHasContent(p!)).toBe(true);
  });

  it('nicht sichtbar oder ungültig ergibt null', () => {
    expect(parseProfileView(null)).toBeNull();
    expect(parseProfileView([])).toBeNull();
    expect(parseProfileView({ name: 'ohne id' })).toBeNull();
    const empty = parseProfileView({ user_id: 'u1', name: 'Bea' })!;
    expect(profileHasContent(empty)).toBe(false);
  });

  it('Sparten-Namen finden ihren Stil-Schlüssel', () => {
    expect(sparteKeyOf('Fährte')).toBe('faehrte');
    expect(sparteKeyOf('Unterordnung')).toBe('unterordnung');
    expect(sparteKeyOf(' Mantrailing ')).toBe('mantrailing');
  });
});

describe('Community: Texte', () => {
  it('alle Sprachen haben dieselben Schlüssel', () => {
    const keys = Object.keys(communityResources.de).sort();
    for (const [lang, dict] of Object.entries(communityResources)) {
      expect([lang, Object.keys(dict).sort()]).toEqual([lang, keys]);
    }
  });

  it('Platzhalter stimmen mit Deutsch überein', () => {
    const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    const de = communityResources.de as Record<string, string>;
    for (const [lang, dict] of Object.entries(communityResources)) {
      for (const [key, value] of Object.entries(dict as Record<string, string>)) {
        expect([lang, key, vars(value)]).toEqual([lang, key, vars(de[key])]);
      }
    }
  });
});
