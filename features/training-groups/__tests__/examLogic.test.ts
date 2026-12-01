import { helperSummary, isFull, kindLabel, localStatus, sortExams, validateExamInput } from '../exams/examLogic';
import { clubExamResources } from '../exams/i18n';

jest.mock('@/features/training-groups/registerResources', () => ({ registerGroupResources: jest.fn() }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

describe('Vereinsprüfung: Logik', () => {
  it('kommende zuerst (nächste oben), danach Vergangenes (neuestes oben)', () => {
    const e = (examId: string, examDate: string, status: 'draft' | 'published' | 'done' | 'cancelled' = 'published') => ({ examId, examDate, status });
    const list = [e('a', '2026-01-01', 'done'), e('b', '2027-06-01'), e('c', '2027-03-01', 'draft'), e('d', '2026-06-01', 'cancelled'), e('e', '2026-11-01')];
    expect(sortExams(list, '2026-12-01').map(x => x.examId)).toEqual(['c', 'b', 'e', 'd', 'a']);
  });
  it('Anzeige, Stand und Helfer:innen', () => {
    expect(kindLabel('igp', '2', 'Andere')).toBe('IGP 2');
    expect(kindLabel('bh', null, 'Andere')).toBe('BH/VT');
    expect(kindLabel('other', null, 'Andere')).toBe('Andere');
    expect(localStatus('interest')).toBe('planned');
    expect(localStatus('confirmed')).toBe('confirmed');
    expect(isFull({ maxStarters: null, startersCount: 59 })).toBe(false);
    expect(isFull({ maxStarters: 3, startersCount: 3 })).toBe(true);
    const s = helperSummary({ helpersNeeded: { layer: 2 }, helpers: [{ helperId: 'h1', userId: 'me', role: 'catering', name: null }] }, 'me');
    expect(s).toEqual([{ role: 'layer', need: 2, names: [], mine: null },
      { role: 'catering', need: 0, names: [null], mine: { helperId: 'h1', userId: 'me', role: 'catering', name: null } }]);
  });
  it('prüft das Formular wie der Server', () => {
    const ok = { title: 'Prüfung', examDate: '2027-05-01', examKinds: ['bh' as const], practice: false };
    expect(validateExamInput(ok)).toBeNull();
    expect(validateExamInput({ ...ok, title: ' ' })).toBe('title');
    expect(validateExamInput({ ...ok, examDate: '' })).toBe('date');
    expect(validateExamInput({ ...ok, examKinds: [] })).toBe('kinds');
    expect(validateExamInput({ ...ok, entryDeadline: '2027-05-02' })).toBe('deadline');
    expect(validateExamInput({ ...ok, officialUrl: 'http://tkgs.ch/x' })).toBe('url');
    expect(validateExamInput({ ...ok, maxStarters: 0 })).toBe('max');
  });
  it('alle Sprachen haben dieselben Texte und Platzhalter', () => {
    const keys = Object.keys(clubExamResources.de).sort();
    for (const [lang, messages] of Object.entries(clubExamResources)) {
      expect([lang, Object.keys(messages).sort()]).toEqual([lang, keys]);
      for (const k of keys) {
        const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
        expect([lang, k, ph((messages as Record<string, string>)[k])]).toEqual([lang, k, ph((clubExamResources.de as Record<string, string>)[k])]);
      }
    }
  });
});
