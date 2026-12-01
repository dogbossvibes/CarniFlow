import { GroupApiError } from '../groups/groupRpc';
import { createGroupExamResultService, createGroupExamService, examFields, parseExam, parseExamDetail, parseExamEntry, parseExamResult } from '../groups/examService';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
let mockUuid = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `60000000-0000-4000-8000-${String(++mockUuid).padStart(12, '0')}` }));

const ME = 'a1111111-1111-4111-8111-111111111111';
const BEA = 'b2222222-2222-4222-8222-222222222222';
const GROUP = '10000000-0000-4000-8000-000000000001';
const EXAM = '90000000-0000-4000-8000-000000000001';
const ENTRY = 'a1000000-0000-4000-8000-000000000001';
const DOG = 'b0000000-0000-4000-8000-0000000000b1';
const exam = (over: Record<string, unknown> = {}) => ({ examId: EXAM, groupId: GROUP, createdByUserId: ME, title: 'Herbstprüfung', examDate: '2027-05-01',
  location: 'Clubgelände', examKinds: ['bh', 'igp'], judge: null, entryDeadline: '2027-04-15', maxStarters: 12, officialUrl: 'https://www.tkgs.ch/de/pruefungswesen',
  practice: false, notes: null, helpersNeeded: { layer: 2 }, status: 'published', startersCount: 1, createdAtMs: 1, updatedAtMs: 2, ...over });
const entry = (over: Record<string, unknown> = {}) => ({ entryId: ENTRY, handlerUserId: BEA, handlerName: 'Bea', dog: { dogId: DOG, name: 'Luna', breed: null },
  examType: 'igp', examLevel: 'IGP 1', state: 'interest', updatedAtMs: 3, ...over });
const detail = (over: Record<string, unknown> = {}) => ({ ...exam(), entries: [entry()], helpers: [], ...over });
const ok = (body: Record<string, unknown>) => ({ version: 1, serverNowMs: 5, ...body });

function client(respond: (action: string, request: Record<string, unknown>) => Record<string, unknown>) {
  const calls: { endpoint: string; action: string; request: Record<string, unknown> }[] = [];
  return { calls, client: { call: jest.fn(async (_u: string, endpoint: string, action: string, request: Record<string, unknown>) => {
    calls.push({ endpoint, action, request }); return respond(action, request); }), dispose: jest.fn() } as never };
}

describe('Vereinsprüfung: Antworten prüfen', () => {
  it('liest Prüfung, Startliste und Helfer:innen; ehemaliges Mitglied ohne Namen und Hund', () => {
    const d = parseExamDetail(detail({ entries: [entry({ handlerName: null, dog: null })],
      helpers: [{ helperId: '61000000-0000-4000-8000-000000000001', userId: ME, role: 'layer', name: 'Anna' }] }));
    expect(d).toMatchObject({ examId: EXAM, status: 'published', examKinds: ['bh', 'igp'], helpersNeeded: { layer: 2 } });
    expect(d.entries[0]).toMatchObject({ handlerName: null, dog: null, state: 'interest' });
    expect(d.helpers[0]).toMatchObject({ role: 'layer', name: 'Anna' });
  });
  it('lehnt Unstimmiges ab', () => {
    expect(() => parseExam(exam({ status: 'archived' }))).toThrow('GROUP_INVALID_RESPONSE');
    expect(() => parseExam(exam({ examDate: '1.5.2027' }))).toThrow('GROUP_INVALID_RESPONSE');
    expect(() => parseExam(exam({ entryDeadline: '2027-05-02' }))).toThrow('GROUP_INVALID_RESPONSE');
    expect(() => parseExam(exam({ officialUrl: 'http://www.tkgs.ch/x' }))).toThrow('GROUP_INVALID_RESPONSE');
    expect(() => parseExam(exam({ examKinds: [] }))).toThrow('GROUP_INVALID_RESPONSE');
    expect(() => parseExam(exam({ helpersNeeded: { boss: 1 } }))).toThrow('GROUP_INVALID_RESPONSE');
    expect(() => parseExam(exam({ maxStarters: 99 }))).toThrow('GROUP_INVALID_RESPONSE');
    expect(() => parseExamEntry(entry({ state: 'passed' }))).toThrow('GROUP_INVALID_RESPONSE');
    expect(() => parseExamDetail(detail({ entries: [entry({ examType: 'agility' })] }))).toThrow('GROUP_INVALID_RESPONSE');
    expect(() => parseExamDetail(detail({ entries: [entry(), entry()] }))).toThrow('GROUP_INVALID_RESPONSE');
  });
  it('Eingaben: leere Felder weg, Arten sortiert, Helferbedarf ohne Null', () => {
    expect(examFields({ title: ' Prüfung ', examDate: '2027-05-01', examKinds: ['igp', 'bh', 'igp'], practice: true, location: ' ', judge: null,
      helpersNeeded: { layer: 2, decoy: 0 } })).toEqual({ title: 'Prüfung', examDate: '2027-05-01', examKinds: ['bh', 'igp'], practice: true, helpersNeeded: { layer: 2 } });
  });
});

describe('Vereinsprüfung: Anfragen', () => {
  beforeEach(() => { mockUuid = 0; });

  it('Liste nur der eigenen Gruppe; canPlan vom Server', async () => {
    const c = client(() => ok({ groupId: GROUP, canPlan: false, exams: [exam()] }));
    const r = await createGroupExamService(c.client, ME).list(GROUP);
    expect(c.calls[0]).toEqual({ endpoint: 'training_group_exam_v1', action: 'list', request: { groupId: GROUP } });
    expect(r).toMatchObject({ canPlan: false, exams: [{ examId: EXAM }] });
    const other = client(() => ok({ groupId: GROUP, canPlan: false, exams: [exam({ groupId: '10000000-0000-4000-8000-000000000002' })] }));
    await expect(createGroupExamService(other.client, ME).list(GROUP)).rejects.toThrow('GROUP_INVALID_RESPONSE');
  });
  it('Anlegen nach Verbindungsfehler mit derselben ID wiederholen', async () => {
    let first = true;
    const c = client((_a, req) => {
      if (first) { first = false; throw new GroupApiError('GROUP_CONNECTION'); }
      return ok({ exam: detail({ examId: req.examId, entries: [] }) });
    });
    const s = createGroupExamService(c.client, ME);
    const input = { title: 'Herbstprüfung', examDate: '2027-05-01', examKinds: ['bh' as const], practice: false };
    await expect(s.create(GROUP, input)).rejects.toThrow('GROUP_CONNECTION');
    await s.create(GROUP, input);
    expect(c.calls[0].request.examId).toBe(c.calls[1].request.examId);
  });
  it('«Ich starte» schickt eigenen Hund und gibt die Anmeldungs-ID zurück', async () => {
    const c = client(() => ok({ exam: detail({ entries: [entry({ entryId: '60000000-0000-4000-8000-000000000001' })] }) }));
    const r = await createGroupExamService(c.client, BEA).enter(EXAM, { dogId: DOG, examType: 'igp', examLevel: 'IGP 1' });
    expect(c.calls[0]).toEqual({ endpoint: 'training_group_exam_v1', action: 'enter',
      request: { examId: EXAM, entryId: '60000000-0000-4000-8000-000000000001', dogId: DOG, examType: 'igp', examLevel: 'IGP 1' } });
    expect(r.entryId).toBe('60000000-0000-4000-8000-000000000001');
  });
  it('Antwort zu anderer Prüfung wird abgelehnt', async () => {
    const c = client(() => ok({ exam: detail({ examId: '90000000-0000-4000-8000-000000000002' }) }));
    await expect(createGroupExamService(c.client, ME).publish(EXAM)).rejects.toThrow('GROUP_INVALID_RESPONSE');
  });
  it('Helfer:in mit Rolle und an/aus', async () => {
    const c = client(() => ok({ exam: detail() }));
    await createGroupExamService(c.client, ME).help(EXAM, 'decoy', false, '61000000-0000-4000-8000-000000000001');
    expect(c.calls[0].request).toEqual({ examId: EXAM, helperId: '61000000-0000-4000-8000-000000000001', role: 'decoy', on: false });
  });
});

describe('Vereinsprüfung: Ergebnis', () => {
  const result = (over: Record<string, unknown> = {}) => ({ entryId: ENTRY, examId: EXAM, enteredByUserId: ME,
    sections: [{ key: 'A', label: 'Fährte', points: 92, maxPoints: 100, passed: null }], totalPoints: 92, maxPoints: 100,
    rating: 'SG', passed: true, placement: null, notes: null, state: 'pending', respondedAtMs: null, updatedAtMs: 4, ...over });
  it('liest Ergebnisse streng', () => {
    expect(parseExamResult(result())).toMatchObject({ state: 'pending', totalPoints: 92, sections: [{ key: 'A', points: 92 }] });
    expect(() => parseExamResult(result({ state: 'maybe' }))).toThrow('GROUP_INVALID_RESPONSE');
    expect(() => parseExamResult(result({ sections: [{ key: 'A', label: 'Fährte', points: 101, maxPoints: 100, passed: null }] }))).toThrow('GROUP_INVALID_RESPONSE');
    expect(() => parseExamResult(result({ placement: 0 }))).toThrow('GROUP_INVALID_RESPONSE');
  });
  it('Eintragen schickt nur gesetzte Felder; Antwort zu anderer Anmeldung abgelehnt', async () => {
    const c = client(() => ok({ result: result() }));
    const s = createGroupExamResultService(c.client, ME);
    await s.set(EXAM, ENTRY, { sections: [{ key: 'A', label: 'Fährte', points: 92, maxPoints: 100, passed: null }], passed: true, rating: ' ', placement: null });
    expect(c.calls[0]).toEqual({ endpoint: 'training_group_exam_result_v1', action: 'set',
      request: { examId: EXAM, entryId: ENTRY, sections: [{ key: 'A', label: 'Fährte', points: 92, maxPoints: 100 }], passed: true } });
    const other = client(() => ok({ result: result({ entryId: 'a1000000-0000-4000-8000-000000000009' }) }));
    await expect(createGroupExamResultService(other.client, ME).respond(EXAM, ENTRY, 'accept')).rejects.toThrow('GROUP_INVALID_RESPONSE');
  });
  it('Liste nur dieser Prüfung', async () => {
    const c = client(() => ok({ examId: EXAM, canEnter: true, results: [result()] }));
    expect(await createGroupExamResultService(c.client, ME).list(EXAM)).toMatchObject({ canEnter: true, results: [{ entryId: ENTRY }] });
    const bad = client(() => ok({ examId: EXAM, canEnter: false, results: [result({ examId: '90000000-0000-4000-8000-000000000002' })] }));
    await expect(createGroupExamResultService(bad.client, ME).list(EXAM)).rejects.toThrow('GROUP_INVALID_RESPONSE');
  });
});
