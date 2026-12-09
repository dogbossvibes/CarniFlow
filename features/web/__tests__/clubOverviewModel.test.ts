import type { ClubExam } from '@/features/tracking-exchange/groups/examService';
import type { TrainingPlan } from '@/features/tracking-exchange/groups/planService';
import { buildAgenda, buildTodos, filterAgenda, localDay, nextDeadline, nextOf, planYesCount } from '../club/clubOverviewModel';

const today = '2026-12-07';
const now = new Date(2026, 11, 7, 10, 0).getTime();
const at = (d: number, h = 9) => new Date(2026, 11, d, h, 0).getTime();
const plan = (id: string, startsAtMs: number, status: TrainingPlan['status'] = 'published'): TrainingPlan => ({
  planId: id, groupId: 'g', createdByUserId: null, title: `Plan ${id}`, startsAtMs, meetingPoint: 'Wiese', meetingLat: null, meetingLng: null,
  notes: null, status, sessionId: null, createdAtMs: 0, updatedAtMs: 0,
});
const exam = (id: string, examDate: string, status: ClubExam['status'] = 'published', entryDeadline: string | null = null, startersCount = 3): ClubExam => ({
  examId: id, groupId: 'g', createdByUserId: null, title: `Prüfung ${id}`, examDate, location: 'Platz', examKinds: ['igp'] as ClubExam['examKinds'],
  judge: null, entryDeadline, maxStarters: null, officialUrl: null, practice: false, notes: null, helpersNeeded: {}, status, startersCount, createdAtMs: 0, updatedAtMs: 0,
});

describe('Vereins-Übersicht im Browser', () => {
  it('mischt Trainingstage und Prüfungen nach Datum, ohne Vergangenes und Abgesagtes', () => {
    const rows = buildAgenda({
      plans: [plan('p1', at(13)), plan('p2', at(1)), plan('p3', at(20), 'cancelled'), plan('p4', at(27), 'draft'), plan('p5', at(7, 6), 'started')],
      exams: [exam('e1', '2027-01-02'), exam('e2', '2026-11-30'), exam('e3', '2026-12-20', 'cancelled')],
      today, nowMs: now, yesByPlan: new Map([['p1', 5]]),
    });
    expect(rows.map(r => r.id)).toEqual(['p5', 'p1', 'p4', 'e1']);
    expect(rows.find(r => r.id === 'p1')!.count).toBe(5);
    expect(rows.find(r => r.id === 'p5')!.day).toBe(localDay(at(7, 6)));
    expect(rows.find(r => r.id === 'e1')!.count).toBe(3);
  });

  it('Prüfungsstatus: Entwurf, Meldung offen, Meldung geschlossen nach Meldeschluss', () => {
    const rows = buildAgenda({ plans: [], exams: [exam('a', '2027-01-02', 'draft'), exam('b', '2027-01-03', 'published', '2027-01-01'), exam('c', '2027-01-04', 'published', '2026-12-01')], today, nowMs: now });
    expect(rows.map(r => r.status)).toEqual(['draft', 'entryOpen', 'entryClosed']);
  });

  it('Filter und nächster Termin je Art (Entwürfe zählen nicht)', () => {
    const rows = buildAgenda({ plans: [plan('d', at(8), 'draft'), plan('p', at(13))], exams: [exam('e', '2027-01-02')], today, nowMs: now });
    expect(filterAgenda(rows, 'exam').map(r => r.id)).toEqual(['e']);
    expect(filterAgenda(rows, 'all')).toHaveLength(3);
    expect(nextOf(rows, 'plan')!.id).toBe('p');
  });

  it('Zusagen: verschiedene Hundeführer:innen mit «ja»', () => {
    expect(planYesCount([
      { handlerUserId: 'a', handlerResponse: 'yes' }, { handlerUserId: 'a', handlerResponse: 'yes' },
      { handlerUserId: 'b', handlerResponse: 'no' }, { handlerUserId: 'c', handlerResponse: 'yes' },
    ])).toBe(2);
  });

  it('Meldeschluss: frühester offener, vergangene zählen nicht', () => {
    expect(nextDeadline([exam('a', '2027-01-02', 'published', '2026-12-19'), exam('b', '2027-02-02', 'published', '2026-12-10'), exam('c', '2027-01-05', 'published', '2026-12-01')], today))
      .toEqual({ examId: 'b', title: 'Prüfung b', deadline: '2026-12-10' });
    expect(nextDeadline([exam('d', '2027-01-02', 'draft', '2026-12-19')], today)).toBeNull();
  });

  it('Zu erledigen: Anfragen, Meldeschluss in 14 Tagen, Entwürfe', () => {
    const agenda = buildAgenda({ plans: [plan('d', at(27), 'draft')], exams: [], today, nowMs: now });
    const todos = buildTodos({ requestCount: 3, agenda, deadline: { examId: 'e', title: 'Prüfung e', deadline: '2026-12-19' }, today });
    expect(todos.map(t => t.kind)).toEqual(['requests', 'deadline', 'draft']);
    expect(todos[2].targetId).toBe('d');
    expect(buildTodos({ requestCount: 0, agenda: [], deadline: { examId: 'e', title: 'x', deadline: '2027-02-01' }, today })).toEqual([]);
  });
});
