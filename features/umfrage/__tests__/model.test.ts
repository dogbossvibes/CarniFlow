import { bestDate, deadlineIso, isoFromCh, parseCreate, parsePollResults, peopleInGroup, pollTitle, umfragePath, unanswered } from '../model';

const raw = {
  umfrage: { id: 'u1', titel: null, trainer_name: 'Lea', arten: ['Fährte'], notiz: 'Bitte Leine', status: 'offen',
    antwort_bis: '2026-12-20T22:59:00Z', plaetze: 8, namen_sichtbar: false, erinnert_at: null, festgelegt_termin_id: null },
  is_trainer: true, can_answer: false,
  termine: [
    { id: 't1', datum: '2026-12-21', von: '09:00', bis: '11:00', ort: 'Wald', ja: 3, evtl: 1, nein: 0 },
    { id: 't2', datum: '2026-12-22', von: '09:00', bis: '', ort: null, ja: 3, evtl: 2, nein: 1 },
    { id: '', datum: 'x' },
  ],
  mine: { t1: 'ja', t2: 'kaputt' },
  invited: 5, answered: 4, teilnahme: { zugesagt: 0, warteliste: 0 },
  groups: [{ group_id: 'g1', title: 'Welpen' }, { group_id: 'g2' }],
  people: [
    { user_id: 'p1', name: 'Anna', group_ids: ['g1'], answers: { t1: 'ja' }, teilnahme: null },
    { user_id: 'p2', name: 'Ben', group_ids: ['g1', 'g2'], answers: {}, teilnahme: 'warteliste' },
    { name: 'ohne id' },
  ],
};

it('liest Ergebnisse robust und verwirft ungültige Einträge', () => {
  const r = parsePollResults(raw)!;
  expect(r.id).toBe('u1');
  expect(r.plaetze).toBe(8);
  expect(r.termine.map(t => t.id)).toEqual(['t1', 't2']);
  expect(r.mine).toEqual({ t1: 'ja' });
  expect(r.groups).toEqual([{ groupId: 'g1', title: 'Welpen' }]);
  expect(r.people.map(p => p.userId)).toEqual(['p1', 'p2']);
  expect(r.people[1].teilnahme).toBe('warteliste');
  expect(parsePollResults(null)).toBeNull();
  expect(parsePollResults({ umfrage: {} })).toBeNull();
});

it('Titel, bester Termin, Filter und Unbeantwortete', () => {
  const r = parsePollResults(raw)!;
  expect(pollTitle(r, 'Umfrage')).toBe('Fährte');
  expect(pollTitle({ titel: 'Seminar', arten: [] }, 'Umfrage')).toBe('Seminar');
  expect(pollTitle({ titel: null, arten: [] }, 'Umfrage')).toBe('Umfrage');
  expect(bestDate(r.termine)?.id).toBe('t2');
  expect(bestDate([{ ...r.termine[0], ja: 0, evtl: 0 }])).toBeNull();
  expect(peopleInGroup(r.people, 'g2').map(p => p.userId)).toEqual(['p2']);
  expect(peopleInGroup(r.people, null)).toHaveLength(2);
  expect(unanswered(r.people)).toBe(1);
});

it('Datum, Frist, Erstellen-Antwort und Push-Ziel', () => {
  expect(isoFromCh('5.1.2027')).toBe('2027-01-05');
  expect(isoFromCh('31.02.2027')).toBeNull();
  expect(isoFromCh('2027-01-05')).toBeNull();
  const d = new Date(deadlineIso(new Date(2027, 0, 5, 8, 0)));
  expect([d.getDate(), d.getHours(), d.getMinutes()]).toEqual([5, 23, 59]);
  expect(parseCreate({ umfrage_id: 'u1', invited: 7, skipped_groups: ['g'] })).toEqual({ umfrageId: 'u1', invited: 7, skippedGroups: 1, error: null });
  expect(parseCreate({ error: 'no_recipients' }).error).toBe('no_recipients');
  expect(parseCreate(null).error).toBe('failed');
  expect(umfragePath({ umfrage_id: '0b4f6c7e-1a2b-4c3d-8e9f-0123456789ab' })).toBe('/umfrage/0b4f6c7e-1a2b-4c3d-8e9f-0123456789ab');
  expect(umfragePath({ umfrage_id: '../x' })).toBe('/training-hub');
  expect(umfragePath(undefined)).toBe('/training-hub');
});
