import { buildHubEntries, daysUntil, isLead, nextExam, nextPlan, parseSnapshot, pickEntry, serializeSnapshot, type HubEntry } from '../clubHubModel';
import type { TrainingGroup } from '@/features/tracking-exchange/groups/groupModels';
import type { GroupClub } from '@/features/subscription/clubPlan';
import type { ClubExam } from '@/features/tracking-exchange/groups/examService';
import type { TrainingPlan } from '@/features/tracking-exchange/groups/planService';
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const ME = 'u-me';
const member = (userId: string, isOrganizer = false) => ({ userId, isOrganizer, displayName: userId, membershipId: `m-${userId}`, isTrainer: false }) as unknown as TrainingGroup['members'][number];
const group = (groupId: string, title: string, ownerUserId: string, members: TrainingGroup['members'], status: 'active' | 'ended' = 'active'): TrainingGroup =>
  ({ groupId, title, ownerUserId, status, createdAtMs: 1, shareOutside: false, members });
const club: GroupClub = { tier: 'club', mySeat: true, seatLimit: 6, seatsUsed: 4, activeUntilMs: 2_000_000_000_000, seatUserIds: ['a', 'b'] };

describe('Vereinshub-Logik', () => {
  const groups = [
    group('g-free', 'Ohne Abo', ME, [member(ME)]),
    group('g-member', 'B-Verein', 'x', [member('x'), member(ME)]),
    group('g-org', 'A-Verein', 'y', [member('y'), member(ME, true)]),
    group('g-owner', 'Z-Verein', ME, [member(ME), member('z')]),
    group('g-ended', 'Alt', ME, [member(ME)], 'ended'),
  ];
  const clubs = new Map<string, GroupClub | null>([['g-member', club], ['g-org', club], ['g-owner', club], ['g-free', null]]);

  it('freigeschaltete Vereine zuerst, dann Rolle, dann Name; beendete Gruppen fehlen', () => {
    const list = buildHubEntries(groups, clubs, ME);
    expect(list.map(e => e.groupId)).toEqual(['g-owner', 'g-org', 'g-member', 'g-free']);
    expect(list.map(e => e.role)).toEqual(['owner', 'organizer', 'member', 'owner']);
    expect(list[0].memberCount).toBe(2);
    expect(isLead(list[1])).toBe(true);
    expect(isLead(list[2])).toBe(false);
  });

  it('Auswahl: gespeicherte Wahl, sonst erster Verein, ohne Verein null', () => {
    const list = buildHubEntries(groups, clubs, ME);
    expect(pickEntry(list, 'g-member')?.groupId).toBe('g-member');
    expect(pickEntry(list, 'weg')?.groupId).toBe('g-owner');
    expect(pickEntry(list, null)?.groupId).toBe('g-owner');
    expect(pickEntry(list.filter(e => !e.club), null)).toBeNull();
    // Eine nicht freigeschaltete Gruppe kann man bewusst wählen.
    expect(pickEntry(list, 'g-free')?.club).toBeNull();
  });

  it('nächster Trainingstag: nur veröffentlicht/gestartet, frühester zuerst', () => {
    const now = 1_000_000_000_000;
    const p = (planId: string, startsAtMs: number, status: TrainingPlan['status']) => ({ planId, startsAtMs, status, title: planId }) as TrainingPlan;
    expect(nextPlan([p('a', now + 9e6, 'published'), p('b', now + 1e6, 'draft'), p('c', now + 5e6, 'started'), p('d', now - 9e8, 'published')], now)?.planId).toBe('c');
    expect(nextPlan([p('x', now + 1, 'cancelled')], now)).toBeNull();
  });

  it('nächste Prüfung: abgesagte zählen nicht, sonst kommende zuerst', () => {
    const e = (examId: string, examDate: string, status: ClubExam['status']) => ({ examId, examDate, status }) as ClubExam;
    expect(nextExam([e('alt', '2026-11-01', 'done'), e('neu', '2027-01-02', 'published'), e('weg', '2026-12-20', 'cancelled')], '2026-12-05')?.examId).toBe('neu');
    expect(nextExam([e('alt', '2026-11-01', 'done')], '2026-12-05')?.examId).toBe('alt');
    expect(nextExam([], '2026-12-05')).toBeNull();
  });

  it('Tage bis zur Prüfung, auch über Monats- und Jahresgrenzen', () => {
    expect(daysUntil('2026-12-05', '2026-12-05')).toBe(0);
    expect(daysUntil('2027-01-02', '2026-12-05')).toBe(28);
    expect(daysUntil('2026-12-01', '2026-12-05')).toBe(-4);
  });

  it('Offline-Stand: speichert keine Platzlisten anderer Personen und liest Unsinn nicht ein', () => {
    const entries: HubEntry[] = buildHubEntries(groups, clubs, ME);
    const raw = serializeSnapshot({ savedAtMs: 5, entries, selectedId: 'g-org', plan: { title: 'Fährtentag', startsAtMs: 9 }, exam: null });
    expect(raw).not.toContain('seatUserIds');
    const back = parseSnapshot(raw);
    expect(back?.selectedId).toBe('g-org');
    expect(back?.entries.map(e => e.groupId)).toEqual(entries.map(e => e.groupId));
    expect(back?.entries[0].club?.seatLimit).toBe(6);
    expect(back?.plan?.title).toBe('Fährtentag');
    expect(parseSnapshot(null)).toBeNull();
    expect(parseSnapshot('kaputt')).toBeNull();
    expect(parseSnapshot(JSON.stringify({ v: 2, entries: [], savedAtMs: 1 }))).toBeNull();
    expect(parseSnapshot(JSON.stringify({ v: 1, savedAtMs: 1, entries: [{ groupId: 'g', title: 't', role: 'boss', memberCount: 1 }] }))?.entries).toEqual([]);
  });
});
