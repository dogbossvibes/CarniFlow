import { heldPlans, isQuietHour, nextMark, parseCourseMatrix, parseWebOverview, presentCount, quotaSummary, setMark } from '../webModel';

const raw = {
  group_id: 'g1', group_title: 'Welpen', min_present: 2, now: '2026-12-09T12:00:00Z',
  plans: [
    { plan_id: 'p1', title: 'T1', starts_at: '2026-11-25T17:00:00Z', status: 'done', reminder_minutes: null },
    { plan_id: 'p2', title: 'T2', starts_at: '2026-12-02T17:00:00Z', status: 'done', reminder_minutes: 1440 },
    { plan_id: 'p3', title: 'T3', starts_at: '2026-12-16T17:00:00Z', status: 'published', reminder_minutes: 60 },
  ],
  people: [
    { user_id: 'u1', name: 'Anna', marks: { p1: 'present', p2: 'present', x: 'bogus' } },
    { user_id: 'u2', name: null, marks: { p1: 'excused' } },
  ],
};

describe('Kurs-Tabelle', () => {
  it('liest die Serverantwort und verwirft Unbekanntes', () => {
    const m = parseCourseMatrix(raw)!;
    expect(m.plans.map(p => p.reminderMinutes)).toEqual([null, 1440, 60]);
    expect(m.people[0].marks).toEqual({ p1: 'present', p2: 'present' });
    expect(m.people[1].name).toBe('—');
    expect(parseCourseMatrix(null)).toBeNull();
  });
  it('zählt nur durchgeführte Termine und die Mindestquote', () => {
    const m = parseCourseMatrix(raw)!;
    expect(heldPlans(m).map(p => p.planId)).toEqual(['p1', 'p2']);
    expect(presentCount(m, m.people[0])).toBe(2);
    expect(quotaSummary(m)).toEqual({ reached: 1, open: 1 });
    expect(quotaSummary({ ...m, minPresent: null })).toEqual({ reached: 0, open: 2 });
  });
  it('Klick-Reihenfolge leer → ✓ → E → – → leer', () => {
    expect(nextMark(undefined)).toBe('present');
    expect(nextMark('present')).toBe('excused');
    expect(nextMark('excused')).toBe('absent');
    expect(nextMark('absent')).toBe('open');
    const m = parseCourseMatrix(raw)!;
    expect(setMark(m, 'u2', 'p1', 'open').people[1].marks).toEqual({});
    expect(setMark(m, 'u2', 'p2', 'absent').people[1].marks).toEqual({ p1: 'excused', p2: 'absent' });
    expect(m.people[1].marks).toEqual({ p1: 'excused' });
  });
});

describe('Übersicht', () => {
  it('liest Mitteilungen und Umfragen nur als Zahlen', () => {
    const o = parseWebOverview({
      announcements: [{ title: 'Halle', created_at: '2026-12-07T10:00:00Z', groups: 2, group_title: 'A', read_count: 12, reader_total: 19 }],
      polls: [{ question: 'Wann?', created_at: '2026-12-07T10:00:00Z', closes_at: null, anonymous: true, groups: 1, group_title: 'A', votes: 9, people: 11 }],
    });
    expect(o.announcements[0]).toMatchObject({ title: 'Halle', groups: 2, readCount: 12 });
    expect(o.polls[0]).toMatchObject({ votes: 9, people: 11, anonymous: true, closesAt: null });
    expect(() => parseWebOverview(null)).toThrow();
  });
  it('Ruhezeit 21–7 Uhr Schweizer Zeit', () => {
    expect(isQuietHour(Date.parse('2026-12-07T21:10:00Z'))).toBe(true); // 22:10 in Zürich
    expect(isQuietHour(Date.parse('2026-12-07T05:30:00Z'))).toBe(true); // 06:30
    expect(isQuietHour(Date.parse('2026-12-07T06:00:00Z'))).toBe(false); // 07:00
    expect(isQuietHour(Date.parse('2026-07-07T18:59:00Z'))).toBe(false); // 20:59 Sommerzeit
  });
});
