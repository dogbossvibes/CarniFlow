import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  buildPlan, checklistProgress, daysUntil, defaultChecklist, examInputFromPlan, normalizeChecklist, openPlansForDog,
  parsePlan, planLink, planPhase, validatePlan, type PlanInput,
} from '../model';
import { cleanUrl, EXAM_ORGS, FALLBACK_ORG, orgById, orgsFor, suggestedOrg } from '../orgs';
import { linkPlanResult, loadPlans, plansKey, removePlan, restorePlan, saveClubExamPlan, savePlan, subscribePlans, toggleChecklistItem } from '../store';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `uuid-${++n}` };
});

const input = (over: Partial<PlanInput> = {}): PlanInput => ({
  dog_id: 'dog-1', exam_date: '2027-01-02', exam_type: 'igp', exam_level: '2', location: 'Musterdorf', club: 'KV Muster',
  status: 'registered', country: 'CH', org_id: 'ch_tkgs', own_url: null, checklist: defaultChecklist(), notes: null, ...over,
});

describe('orgs', () => {
  it('liefert für CH und IGP zuerst TKGS, für Agility TKAMO', () => {
    expect(orgsFor('CH', 'igp')[0].id).toBe('ch_tkgs');
    expect(suggestedOrg('CH', 'agility').id).toBe('ch_tkamo');
  });
  it('fällt ohne Eintrag im Land auf die FCI-Liste zurück', () => {
    expect(orgsFor('FR', 'igp')).toEqual([FALLBACK_ORG]);
    expect(orgsFor(null, 'igp')).toEqual([FALLBACK_ORG]);
    expect(suggestedOrg('US', 'igp').id).toBe(FALLBACK_ORG.id);
  });
  it('hat nur https-Adressen und eindeutige Ids', () => {
    const all = [...EXAM_ORGS, FALLBACK_ORG];
    expect(new Set(all.map(o => o.id)).size).toBe(all.length);
    for (const o of all) expect(o.url).toMatch(/^https:\/\//);
    expect(orgById('ch_tkgs')?.name).toBe('TKGS');
    expect(orgById('gibt_es_nicht')).toBeNull();
  });
  it('akzeptiert nur https-Links', () => {
    expect(cleanUrl('tkgs.ch/x')).toBe('https://tkgs.ch/x');
    expect(cleanUrl('https://example.org/a?b=1')).toBe('https://example.org/a?b=1');
    expect(cleanUrl('http://example.org')).toBeNull();
    expect(cleanUrl('javascript:alert(1)')).toBeNull();
    expect(cleanUrl('nicht eine adresse')).toBeNull();
    expect(cleanUrl('localhost')).toBeNull();
  });
});

describe('model', () => {
  it('rechnet den Countdown in Kalendertagen', () => {
    expect(daysUntil('2027-01-02', '2026-11-30')).toBe(33);
    expect(daysUntil('2026-11-30', '2026-11-30')).toBe(0);
    expect(daysUntil('2026-11-29', '2026-11-30')).toBe(-1);
  });
  it('kennt die Phasen und verbirgt erledigte Planungen', () => {
    const p = buildPlan(input(), { id: 'p1' }, '2026-11-30T10:00:00.000Z');
    expect(planPhase(p, '2026-12-01')).toBe('upcoming');
    expect(planPhase(p, '2027-01-02')).toBe('today');
    expect(planPhase(p, '2027-01-03')).toBe('awaitingResult');
    expect(planPhase({ ...p, result_exam_id: 'e1' }, '2027-01-03')).toBe('done');
    const later = buildPlan(input({ exam_date: '2027-03-20' }), { id: 'p2' }, '2026-11-30T10:00:00.000Z');
    const other = buildPlan(input({ dog_id: 'dog-2' }), { id: 'p3' }, '2026-11-30T10:00:00.000Z');
    const removed = { ...buildPlan(input(), { id: 'p4' }, '2026-11-30T10:00:00.000Z'), deleted_at: '2026-11-30T11:00:00.000Z' };
    expect(openPlansForDog([later, p, other, removed], 'dog-1', '2026-12-01').map(x => x.id)).toEqual(['p1', 'p2']);
  });
  it('prüft Pflichtfelder und eigenen Link', () => {
    expect(validatePlan(input())).toEqual([]);
    expect(validatePlan(input({ exam_date: '2027-02-30' }))).toEqual(['date']);
    expect(validatePlan(input(), 'ftp://x')).toEqual(['url']);
  });
  it('bevorzugt den eigenen Link vor der Organisation', () => {
    const p = buildPlan(input({ own_url: 'verein.ch/pruefung' }), { id: 'p1' }, '2026-11-30T10:00:00.000Z');
    expect(planLink(p)).toEqual({ url: 'https://verein.ch/pruefung', orgId: null });
    expect(planLink({ ...p, own_url: null })).toEqual({ url: 'https://www.tkgs.ch/de/pruefungswesen', orgId: 'ch_tkgs' });
  });
  it('liest alte oder kaputte Werte robust und verwirft unbekannte Organisationen', () => {
    expect(parsePlan(null)).toBeNull();
    expect(parsePlan({ id: 'x', dog_id: 'd', exam_date: 'gestern', exam_type: 'igp' })).toBeNull();
    const p = parsePlan({ id: 'x', dog_id: 'd', exam_date: '2027-01-02', exam_type: 'igp', status: 'komisch', org_id: 'weg', country: 'ZZ', checklist: 'nein' });
    expect(p).toMatchObject({ status: 'planned', org_id: null, country: null, checklist: [], deleted_at: null });
  });
  it('bereinigt die Checkliste', () => {
    const items = normalizeChecklist([
      { id: 'a', builtin: 'chip', label: 'x', done: true }, { id: 'a', builtin: 'chip' }, { id: 'b', label: '  ' }, { id: 'c', label: 'Leine', done: 1 },
    ]);
    expect(items).toEqual([{ id: 'a', builtin: 'chip', label: null, done: true }, { id: 'c', builtin: null, label: 'Leine', done: false }]);
    expect(checklistProgress(items)).toEqual({ done: 1, total: 2 });
  });
  it('belegt das Prüfungsbuch vor, ohne Punkte zu erfinden', () => {
    const p = buildPlan(input(), { id: 'p1' }, '2026-11-30T10:00:00.000Z');
    const exam = examInputFromPlan(p);
    expect(exam).toMatchObject({ dog_id: 'dog-1', exam_date: '2027-01-02', exam_type: 'igp', exam_level: '2', club: 'KV Muster', location: 'Musterdorf', passed: null, total_points: null });
    expect(exam.sections.map(sec => sec.points)).toEqual([null, null, null]);
  });
});

describe('store', () => {
  beforeEach(async () => { await AsyncStorage.clear(); });

  it('speichert, ändert, entfernt weich und stellt wieder her', async () => {
    const saved = await savePlan('u1', input());
    expect((await loadPlans('u1')).country).toBe('CH');
    const edited = await savePlan('u1', input({ status: 'confirmed' }), saved.id);
    expect(edited.created_at).toBe(saved.created_at);
    expect(edited.status).toBe('confirmed');
    const item = edited.checklist[0].id;
    expect((await toggleChecklistItem('u1', saved.id, item))?.checklist[0].done).toBe(true);
    expect((await removePlan('u1', saved.id))?.deleted_at).toBeTruthy();
    expect((await loadPlans('u1')).plans).toHaveLength(1);
    expect((await restorePlan('u1', saved.id))?.deleted_at).toBeNull();
    expect((await linkPlanResult('u1', saved.id, 'exam-9'))?.result_exam_id).toBe('exam-9');
    expect((await loadPlans('u2')).plans).toEqual([]);
  });

  it('behält unlesbare Einträge beim Schreiben und überschreibt keinen kaputten Speicher', async () => {
    const foreign = { id: 'alt', future: true };
    await AsyncStorage.setItem(plansKey('u1'), JSON.stringify({ version: 1, country: null, plans: [foreign] }));
    await savePlan('u1', input());
    const raw = JSON.parse((await AsyncStorage.getItem(plansKey('u1')))!);
    expect(raw.plans[0]).toEqual(foreign);
    expect(raw.plans).toHaveLength(2);

    await AsyncStorage.setItem(plansKey('u3'), '{kaputt');
    await expect(savePlan('u3', input())).rejects.toThrow('EXAM_PLAN_STORAGE_CORRUPT');
    expect(await AsyncStorage.getItem(plansKey('u3'))).toBe('{kaputt');
    expect((await loadPlans('u3')).plans).toEqual([]);
  });

  it('überschreibt fremde Formate (andere Version, Liste, null) nicht und lässt andere Schlüssel unberührt', async () => {
    const other = 'anyvo.examBook.v1:u4';
    await AsyncStorage.setItem(other, '{"exams":[{"id":"e1"}]}');
    for (const raw of ['{"version":2,"plans":[]}', '[]', 'null', '"text"']) {
      await AsyncStorage.setItem(plansKey('u4'), raw);
      await expect(savePlan('u4', input())).rejects.toThrow('EXAM_PLAN_STORAGE_CORRUPT');
      expect(await AsyncStorage.getItem(plansKey('u4'))).toBe(raw);
      expect((await loadPlans('u4')).plans).toEqual([]);
    }
    expect(await AsyncStorage.getItem(other)).toBe('{"exams":[{"id":"e1"}]}');
  });

  it('meldet Änderungen an offene Ansichten, etwa «Rückgängig» nach dem Entfernen', async () => {
    const seen: number[] = [];
    const stop = subscribePlans((uid, state) => { if (uid === 'u5') seen.push(state.plans.filter(p => !p.deleted_at).length); });
    const saved = await savePlan('u5', input());
    await removePlan('u5', saved.id);
    await restorePlan('u5', saved.id);
    stop();
    await removePlan('u5', saved.id);
    expect(seen).toEqual([1, 0, 1]);
  });

  it('«Ich starte» im Verein: legt an, aktualisiert dieselbe Planung und behält Eigenes', async () => {
    const club = { dog_id: 'dog-1', exam_date: '2027-05-01', exam_type: 'igp', exam_level: '1', location: 'Clubgelände', club: 'KV Muster',
      status: 'planned' as const, own_url: 'https://www.tkgs.ch/de/pruefungswesen' };
    const first = await saveClubExamPlan('c1', 'exam-1', club);
    expect(first).toMatchObject({ club_exam_id: 'exam-1', status: 'planned', checklist: defaultChecklist(), org_id: null });
    await savePlan('c1', { ...input(), ...club, notes: 'Eigene Notiz', own_url: 'https://verein.example/x' }, first.id);
    await toggleChecklistItem('c1', first.id, first.checklist[0].id);
    const again = await saveClubExamPlan('c1', 'exam-1', { ...club, exam_date: '2027-05-02', status: 'registered', own_url: null });
    expect(again.id).toBe(first.id);
    expect(again).toMatchObject({ exam_date: '2027-05-02', status: 'registered', notes: 'Eigene Notiz', own_url: 'https://verein.example/x', club_exam_id: 'exam-1' });
    expect(again.checklist[0].done).toBe(true);
    expect(again.created_at).toBe(first.created_at);
    // Anderer Hund oder entfernte Planung → neue Planung, die alte bleibt.
    await saveClubExamPlan('c1', 'exam-1', { ...club, dog_id: 'dog-2' });
    await removePlan('c1', first.id);
    await saveClubExamPlan('c1', 'exam-1', club);
    const all = (await loadPlans('c1')).plans;
    expect(all).toHaveLength(3);
    expect(all.find(p => p.id === first.id)?.deleted_at).toBeTruthy();
  });

  it('normales Bearbeiten behält den Bezug zur Vereinsprüfung', async () => {
    const p = await saveClubExamPlan('c2', 'exam-7', { dog_id: 'dog-1', exam_date: '2027-05-01', exam_type: 'bh', exam_level: null, location: null, club: null, status: 'planned', own_url: null });
    expect((await savePlan('c2', input({ exam_type: 'bh' }), p.id)).club_exam_id).toBe('exam-7');
    expect(parsePlan({ ...p, club_exam_id: 42 })?.club_exam_id).toBeNull();
  });

  it('bestätigtes Vereinsergebnis füllt «Ergebnis eintragen» vor und bleibt beim Nachführen erhalten', async () => {
    const club_result = { sections: [{ key: 'A', label: 'Fährte', points: 92, maxPoints: 100, passed: null }], total_points: 92, max_points: 100, rating: 'SG', passed: true, placement: 2 };
    const base = { dog_id: 'dog-1', exam_date: '2027-05-01', exam_type: 'ifh', exam_level: '1', location: null, club: 'KV', status: 'confirmed' as const, own_url: null };
    const p = await saveClubExamPlan('c3', 'exam-8', { ...base, club_result });
    const prefill = examInputFromPlan(p);
    expect(prefill).toMatchObject({ sections: club_result.sections, total_points: 92, max_points: 100, rating: 'SG', passed: true, placement: 2, exam_type: 'ifh', exam_level: '1' });
    expect((await saveClubExamPlan('c3', 'exam-8', base)).club_result).toEqual(club_result);
    expect(parsePlan({ ...p, club_result: 'kaputt' })?.club_result).toBeNull();
    expect(examInputFromPlan({ ...p, club_result: null }).sections.map(s => s.points)).toEqual([null]);
  });

  it('lehnt das Bearbeiten einer unbekannten Planung ab', async () => {
    await expect(savePlan('u1', input(), 'fehlt')).rejects.toThrow('EXAM_PLAN_NOT_FOUND');
  });
});
