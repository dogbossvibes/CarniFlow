import { dayKind, disciplineLabelForKey, dogHistory, nextFocusFor, trainingWeek } from '../model';
import type { FeedItem } from '@/services/trainingFeed';
import type { ServerFocus } from '@/services/trainingDocumentService';

const focus = (over: Partial<ServerFocus>): ServerFocus => ({
  id: 'f', owner_id: 'me', dog_id: 'yam', discipline_key: 'system:unterordnung', exercise_identity_id: null,
  source_unit_id: 'u1', source_unit_snapshot_id: 'u1', source_date_snapshot: '2026-12-10', exercise_name_snapshot: 'Fussarbeit',
  source_text_snapshot: 'x', text: 'Ruhiger starten', status: 'open', revision: 1, ...over,
});
const item = (over: Partial<FeedItem>): FeedItem => ({
  id: 'i', owner_id: 'me', dog_id: 'yam', session_date: '2026-12-14', started_at: null, ended_at: null, duration_sec: null,
  rating: null, score: null, notes: null, photos: [], videos: [], audio_files: [], motivation: null, konzentration: null,
  praezision: null, ausdauer: null, trieblage: null, impulskontrolle: null, shared_with_trainer: false, status: 'completed',
  created_at: '2026-12-14T10:00:00Z', source: 'unit', exercises: [], ...over,
});
// Montag 14.12.2026, 12:00 Ortszeit
const NOW = new Date(2026, 11, 14, 12).getTime();

describe('Mein nächster Fokus', () => {
  it('nimmt nur offene Notizen des gewählten Hundes und Kontos, neueste zuerst', () => {
    const rows = [
      focus({ id: 'old', source_date_snapshot: '2026-12-01' }),
      focus({ id: 'new', source_date_snapshot: '2026-12-12', text: 'Zweites Versteck' }),
      focus({ id: 'done', source_date_snapshot: '2026-12-13', status: 'done' }),
      focus({ id: 'other-dog', dog_id: 'malu', source_date_snapshot: '2026-12-13' }),
      focus({ id: 'foreign', owner_id: 'someone', source_date_snapshot: '2026-12-13' }),
      focus({ id: 'blank', text: '   ', source_date_snapshot: '2026-12-13' }),
    ];
    const result = nextFocusFor(rows, 'me', 'yam');
    expect(result.focus?.id).toBe('new');
    expect(result.more).toBe(1);
    expect(nextFocusFor(rows, 'me', 'malu').focus?.id).toBe('other-dog');
  });

  it('zeigt ohne gespeicherte Notiz nichts (keine erfundene Empfehlung)', () => {
    expect(nextFocusFor([], 'me', 'yam')).toEqual({ focus: null, more: 0 });
  });

  it('findet die Sparte über feste Sparten, eigene Kategorien oder gespeicherte Übungen', () => {
    expect(disciplineLabelForKey('system:unterordnung', {}, [])).toBe('Unterordnung');
    expect(disciplineLabelForKey('custom:1', { 'custom:1': 'Tricks' }, [])).toBe('Tricks');
    const feed = [item({ exercises: [{ discipline: 'Nasenarbeit', discipline_key: 'custom:2', exercise_name: 'Suche', rating: null, notes: null, duration_sec: null, seq_index: 0 }] })];
    expect(disciplineLabelForKey('custom:2', {}, feed)).toBe('Nasenarbeit');
    expect(disciplineLabelForKey('custom:3', {}, feed)).toBeNull();
  });
});

describe('Trainingsring', () => {
  const feed = [
    item({ id: 'a', session_date: '2026-12-14' }),
    item({ id: 'b', session_date: '2026-12-13' }),            // Sonntag: Vorwoche
    item({ id: 'c', session_date: '2026-12-15', dog_id: 'malu' }),
    item({ id: 'd', session_date: '2026-12-14', source: 'session', sessionType: 'zughund' }),
  ];
  it('zählt nur Einheiten dieser Woche und dieses Hundes', () => {
    expect(trainingWeek(feed, 'yam', 3, NOW)).toEqual({ done: 1, target: 3, ratio: 1 / 3, state: 'goal' });
    expect(trainingWeek(feed, 'malu', 2, NOW).done).toBe(1);
  });
  it('erfindet ohne gespeichertes Ziel keines (auch nicht den Startwert 3)', () => {
    expect(trainingWeek(feed, 'yam', undefined, NOW)).toEqual({ done: 1, target: null, ratio: 0, state: 'none' });
    expect(trainingWeek(feed, 'yam', null, NOW).state).toBe('none');
    expect(trainingWeek(feed, 'yam', 0, NOW)).toEqual({ done: 1, target: null, ratio: 0, state: 'off' });
  });
});

describe('Trainingsverlauf im Cockpit', () => {
  it('zeigt nur den gewählten Hund, neueste zuerst, mit Sparte, Übungen und Vorschau', () => {
    const feed = [
      item({ id: 'new', session_date: '2026-12-14', exercises: [
        { discipline: 'Unterordnung', exercise_name: 'Fussarbeit', rating: null, notes: 'Schön aufmerksam', duration_sec: null, seq_index: 0, assessment: 'gut' },
        { discipline: 'Unterordnung', exercise_name: 'Sitz', rating: null, notes: null, duration_sec: null, seq_index: 1 },
      ] }),
      item({ id: 'malu', dog_id: 'malu', session_date: '2026-12-14' }),
      item({ id: 'general', session_date: '2026-12-10', notes: 'Nur kurz geübt', exercises: [
        { discipline: 'Fährte', exercise_name: 'Allgemeines Training', rating: null, notes: null, duration_sec: null, seq_index: 0 },
      ] }),
    ];
    const { rows, total } = dogHistory(feed, 'yam');
    expect(total).toBe(2);
    expect(rows.map(r => r.item.id)).toEqual(['new', 'general']);
    expect(rows[0]).toMatchObject({ disciplines: ['Unterordnung'], exercises: ['Fussarbeit', 'Sitz'], preview: 'Schön aufmerksam', assessment: 'gut' });
    expect(rows[1]).toMatchObject({ disciplines: ['Fährte'], exercises: [], preview: 'Nur kurz geübt', assessment: null });
  });

  it('kennt heute und gestern', () => {
    const now = new Date(2026, 11, 14, 9);
    expect(dayKind('2026-12-14', now)).toBe('today');
    expect(dayKind('2026-12-13', now)).toBe('yesterday');
    expect(dayKind('2026-12-01', now)).toBe('date');
  });
});
