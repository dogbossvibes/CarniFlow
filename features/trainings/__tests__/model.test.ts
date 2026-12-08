import {
  addDates, applySignup, batchPlans, batchRequest, daysUntil, freeSeats, groupByMonth, isGoing, joinableCount, nextTraining,
  parseBatchResult, parseMyTrainings, parseSignupState, signupAction, validateBatch, type BatchForm, type MyPlan,
} from '../model';
import { groupNotificationPath } from '@/features/training-groups/groupNotificationPath';

const NOW = Date.parse('2026-12-08T08:00:00Z');
const G = '10000000-0000-4000-8000-000000000001';
const B = '20000000-0000-4000-8000-000000000002';

const raw = {
  plans: [
    { plan_id: 'p2', group_id: 'g1', group_title: 'Junghunde', title: 'Training', starts_at: '2026-12-20T08:30:00Z', duration_minutes: 90,
      batch_id: 'b1', is_lead: false, response: null,
      signup: { open: true, seats: 10, closes_at: '2026-12-19T08:30:00Z', closed: false, in_count: 10, wait_count: 1, my_status: null, my_wait_pos: null, people: null } },
    { plan_id: 'p1', group_id: 'g2', group_title: 'Welpen', title: 'Welpen', starts_at: '2026-12-10T17:30:00Z', batch_id: 'b1', is_lead: false,
      signup: { open: true, seats: 10, closed: false, in_count: 3, wait_count: 0, my_status: 'in' } },
    { plan_id: 'p3', group_id: 'g1', group_title: 'Junghunde', title: 'Alt', starts_at: '2027-01-05T08:30:00Z', is_lead: false, response: 'no',
      signup: { open: false } },
    { plan_id: '', group_id: 'g1', starts_at: 'x' },
  ],
  fixed_polls: [{ umfrage_id: 'u1', title: 'Fährte', trainer_name: 'Sandra', starts_at: '2026-12-14T08:00:00Z', ends_at: '2026-12-14T10:00:00Z', teilnahme: 'zugesagt' }],
  open_polls: [{ umfrage_id: 'u2', title: 'Spezial', answer_until: '2026-12-12T17:00:00Z', answered: false }, { title: 'kaputt' }],
};

it('liest my_trainings, sortiert und verwirft Kaputtes', () => {
  const d = parseMyTrainings(raw);
  expect(d.items.map(i => (i.kind === 'plan' ? i.planId : i.umfrageId))).toEqual(['p1', 'u1', 'p2', 'p3']);
  expect(d.openPolls).toHaveLength(1);
  const p2 = d.items[2] as MyPlan;
  expect(p2.signup).toMatchObject({ open: true, seats: 10, inCount: 10, waitCount: 1, myStatus: null, people: null });
  expect(parseMyTrainings(null)).toEqual({ items: [], openPolls: [] });
});

it('nächstes Training: nur wo ich dabei bin', () => {
  const d = parseMyTrainings(raw);
  expect(nextTraining(d.items, NOW)).toMatchObject({ planId: 'p1' });
  // p1 vorbei → festgelegte Umfrage
  expect(nextTraining(d.items, Date.parse('2026-12-11T08:00:00Z'))).toMatchObject({ umfrageId: 'u1' });
  const p3 = d.items[3];
  expect(isGoing(p3)).toBe(false);
  expect(daysUntil(Date.parse('2026-12-10T17:30:00Z'), NOW)).toBe(2);
});

it('Knopf je nach Stand', () => {
  const base = parseMyTrainings(raw).items as MyPlan[];
  const p2 = base.find(p => p.planId === 'p2')!;
  expect(signupAction(p2)).toBe('waitlist');
  expect(signupAction({ ...p2, signup: { ...p2.signup, inCount: 3 } })).toBe('join');
  expect(signupAction({ ...p2, signup: { ...p2.signup, myStatus: 'wait' } })).toBe('leave');
  expect(signupAction({ ...p2, signup: { ...p2.signup, closed: true } })).toBe('closed');
  expect(signupAction({ ...p2, isLead: true })).toBe('none');
  expect(signupAction({ ...p2, signup: { ...p2.signup, open: false } })).toBe('none');
  expect(freeSeats({ seats: 10, inCount: 12 })).toBe(0);
  expect(freeSeats({ seats: null, inCount: 3 })).toBeNull();
});

it('lokaler Stand nach An-/Abmelden, Warteliste rückt nach', () => {
  const p1 = (parseMyTrainings(raw).items as MyPlan[]).find(p => p.planId === 'p1')!;
  const out = applySignup({ ...p1, signup: { ...p1.signup, seats: 3, waitCount: 1 } }, 'out');
  expect(out.signup).toMatchObject({ myStatus: 'out', inCount: 3, waitCount: 0 });
  const back = applySignup(out, 'wait');
  expect(back.signup).toMatchObject({ myStatus: 'wait', waitCount: 1, myWaitPos: 1 });
});

it('Ausgabe-Paket und «alle freien»', () => {
  const items = parseMyTrainings(raw).items;
  const plans = batchPlans(items, 'b1');
  expect(plans.map(p => p.planId)).toEqual(['p1', 'p2']);
  expect(joinableCount(plans)).toBe(0);
  expect(groupByMonth(items).map(m => [m.key, m.items.length])).toEqual([['2026-12', 3], ['2027-01', 1]]);
});

it('Formular prüfen und Anfrage bauen', () => {
  const f: BatchForm = { groupIds: ['g1'], title: '  Training ', startsAtMs: [NOW + 3_600_000, NOW + 3_600_000, NOW + 7_200_000],
    durationMinutes: 90, meetingPoint: '  ', signup: false, seats: 10, closeMinutes: 1440, reminderMinutes: 1440 };
  expect(validateBatch(f, NOW)).toBeNull();
  expect(validateBatch({ ...f, groupIds: [] }, NOW)).toBe('needGroup');
  expect(validateBatch({ ...f, title: ' ' }, NOW)).toBe('needTitle');
  expect(validateBatch({ ...f, startsAtMs: [] }, NOW)).toBe('needDate');
  expect(validateBatch({ ...f, startsAtMs: [NOW - 1] }, NOW)).toBe('pastDate');
  expect(validateBatch({ ...f, signup: true, seats: 0 }, NOW)).toBe('seats');
  const req = batchRequest(f);
  expect(req).toMatchObject({ title: 'Training', meetingPoint: null, signup: false, seats: null, closeMinutes: null, reminderMinutes: 1440 });
  expect(req.startsAtMs).toEqual([NOW + 3_600_000, NOW + 7_200_000]);
  expect(batchRequest({ ...f, signup: true })).toMatchObject({ seats: 10, closeMinutes: 1440 });
  expect(addDates([3, 1], [2, 3]).length).toBe(3);
  expect(addDates([], Array.from({ length: 30 }, (_, i) => i)).length).toBe(20);
});

it('Ergebnis von plan_batch_create', () => {
  expect(parseBatchResult({ batch_id: 'b', plans: 4, notified: 3 })).toEqual({ batchId: 'b', plans: 4, notified: 3 });
  expect(parseBatchResult({ error: 'limit' })).toEqual({ error: 'limit' });
  expect(parseBatchResult(null)).toEqual({ error: 'failed' });
  expect(parseSignupState({ people: [{ user_id: 'u', name: 'Max', status: 'in' }, { status: 'x' }] }).people).toEqual([{ userId: 'u', name: 'Max', status: 'in' }]);
});

it('Mitteilung «Neue Trainingstermine» öffnet das Paket', () => {
  expect(groupNotificationPath({ groupId: G, batch: B })).toBe(`/trainings/batch/${B}`);
  expect(groupNotificationPath({ groupId: G, batch: 'kaputt' })).toBe(`/groups/${G}`);
});
