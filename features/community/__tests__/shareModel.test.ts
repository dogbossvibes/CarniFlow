import {
  computeMilestones, createArgs, draftKey, examShareKey, isCreateError, parseShareFeed, parseSharedItem,
  togglePaw, type ShareDraft,
} from '../shareModel';
import type { BadgeActivity } from '@/features/badges/model';

const raw = (over: Record<string, unknown> = {}) => ({
  id: 's1', kind: 'badge', audience: 'contacts', created_at: '2026-12-04T10:00:00Z',
  payload: { key: 'badge:streakWeeks:2', badge_id: 'streakWeeks', tier: 2, date: '2026-12-04' },
  dog_name: 'Nala', note: null, group_id: null, group_title: null, author_id: 'u2', author_name: 'Testperson',
  mine: false, state: 'visible', can_hide: false, paws: 3, pawed: false, ...over,
});

const act = (date: string, track = false): BadgeActivity => ({
  date, dogId: null, disciplines: [], startedAt: null, trackMeters: track ? 800 : null, place: null, placeName: null,
});

describe('parseSharedItem', () => {
  it('liest eine Abzeichenkarte', () => {
    expect(parseSharedItem(raw())).toEqual(expect.objectContaining({
      id: 's1', kind: 'badge', dogName: 'Nala', authorName: 'Testperson', paws: 3, pawed: false, hidden: false,
      payload: { key: 'badge:streakWeeks:2', badgeId: 'streakWeeks', tier: 2, date: '2026-12-04' },
    }));
  });

  it('lässt unbekannte Abzeichen, Arten und kaputte Einträge aus', () => {
    expect(parseSharedItem(raw({ payload: { key: 'badge:neu:1', badge_id: 'neu', tier: 1 } }))).toBeNull();
    expect(parseSharedItem(raw({ kind: 'training' }))).toBeNull();
    expect(parseSharedItem(raw({ audience: 'public' }))).toBeNull();
    expect(parseSharedItem(null)).toBeNull();
  });

  it('Prüfung: Punkte nur, wenn der Server sie mitschickt', () => {
    const exam = parseSharedItem(raw({ kind: 'exam', payload: { key: 'exam:x', exam_type: 'igp_fh', exam_level: '1', date: '2026-11-20' } }));
    expect(exam?.payload).toEqual({ key: 'exam:x', examType: 'igp_fh', examLabel: null, examLevel: '1', points: null, maxPoints: null, rating: null, date: '2026-11-20' });
  });

  it('ausgeblendet und gelöschtes Konto', () => {
    const item = parseSharedItem(raw({ state: 'hidden', author_name: '—', can_hide: true }));
    expect(item?.hidden).toBe(true);
    expect(item?.authorName).toBeNull();
    expect(item?.canHide).toBe(true);
  });
});

describe('parseShareFeed', () => {
  it('begrenzt den Zähler und filtert kaputte Karten', () => {
    expect(parseShareFeed({ unseen: 250, items: [raw(), { id: 'x' }] })).toEqual({ unseen: 99, items: [expect.objectContaining({ id: 's1' })] });
    expect(parseShareFeed(null)).toBeNull();
    expect(parseShareFeed({ items: 'nein' })).toBeNull();
  });
});

describe('createArgs', () => {
  const contacts = { audience: 'contacts' as const, groupId: null };

  it('Abzeichen mit Hundename und gekürztem Text', () => {
    const draft: ShareDraft = { kind: 'badge', badgeId: 'streakWeeks', tier: 2, date: '2026-12-04', dogName: ' Nala ' };
    expect(createArgs(draft, contacts, { showDog: true, showPoints: false, note: ` ${'x'.repeat(300)} ` })).toEqual({
      p_kind: 'badge', p_payload: { badge_id: 'streakWeeks', tier: 2, date: '2026-12-04' },
      p_audience: 'contacts', p_group: null, p_dog_name: 'Nala', p_note: 'x'.repeat(280),
    });
  });

  it('ohne Hundename und ohne Text', () => {
    const draft: ShareDraft = { kind: 'milestone', milestoneId: 'trainings', count: 50, date: '2026-12-01', dogName: 'Nala' };
    const args = createArgs(draft, { audience: 'group', groupId: 'g1' }, { showDog: false, showPoints: false, note: '  ' });
    expect(args).toEqual(expect.objectContaining({ p_dog_name: null, p_note: null, p_audience: 'group', p_group: 'g1' }));
  });

  it('Prüfung: Punkte nur mit Schalter UND vorhandenen Punkten (E10), nie Punkte aus der App', () => {
    const draft: ShareDraft = { kind: 'exam', examId: 'loc-1', date: '2026-11-20', label: 'IGP-FH 1', hasPoints: true, dogName: 'Nala' };
    expect(createArgs(draft, contacts, { showDog: true, showPoints: false, note: '' }).p_payload).toEqual({ exam_id: 'loc-1', show_points: false });
    expect(createArgs(draft, contacts, { showDog: true, showPoints: true, note: '' }).p_payload).toEqual({ exam_id: 'loc-1', show_points: true });
    expect(createArgs({ ...draft, hasPoints: false }, contacts, { showDog: false, showPoints: true, note: '' }))
      .toEqual(expect.objectContaining({ p_payload: { exam_id: 'loc-1', show_points: false }, p_dog_name: null }));
  });
});

describe('Hilfen', () => {
  it('Schlüssel wie auf dem Server', () => {
    expect(draftKey({ kind: 'badge', badgeId: 'places', tier: 3, date: '2026-01-01' })).toBe('badge:places:3');
    expect(draftKey({ kind: 'milestone', milestoneId: 'tracks', count: 10, date: '2026-01-01' })).toBe('milestone:tracks:10');
    expect(examShareKey('abc')).toBe('exam:abc');
  });

  it('Pfote umschalten', () => {
    const item = parseSharedItem(raw())!;
    expect(togglePaw(item, true)).toEqual(expect.objectContaining({ pawed: true, paws: 4 }));
    expect(togglePaw(item, false)).toBe(item);
    expect(togglePaw({ ...item, pawed: true, paws: 0 }, false).paws).toBe(0);
  });

  it('kennt die Fehlercodes', () => {
    expect(isCreateError('blocked_word')).toBe(true);
    expect(isCreateError('boom')).toBe(false);
  });
});

describe('computeMilestones', () => {
  it('höchster erreichter Meilenstein je Art mit dem Tag des Erreichens', () => {
    const days = Array.from({ length: 52 }, (_, i) => `2026-0${1 + Math.floor(i / 28)}-${String((i % 28) + 1).padStart(2, '0')}`);
    const acts = [...days.map(d => act(d)), ...['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05'].map(d => act(d, true))];
    const result = computeMilestones(acts, '2024-06-15T08:00:00Z', new Date('2026-12-04T12:00:00Z'));
    expect(result).toEqual([
      { id: 'trainings', count: 50, date: '2026-02-22' },
      { id: 'tracks', count: 5, date: '2026-03-05' },
      { id: 'anyvoYears', count: 2, date: '2026-06-15' },
    ]);
  });

  it('nichts erreicht, ohne Kontodatum', () => {
    expect(computeMilestones([act('2026-01-01')], null)).toEqual([]);
    expect(computeMilestones([], '2026-11-01', new Date('2026-12-04'))).toEqual([]);
  });
});
