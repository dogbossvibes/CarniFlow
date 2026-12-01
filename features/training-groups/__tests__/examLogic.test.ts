import { canEnterResult, helperSummary, isFull, kindLabel, localStatus, parsePoints, resultSectionsFor, resultSnapshot, sortExams, validateExamInput, validateResult } from '../exams/examLogic';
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
  it('Ergebnis: Abteilungen aus dem Katalog, Zahlen, Prüfung, Vorbelegung', () => {
    expect(resultSectionsFor('igp').map(s => [s.key, s.maxPoints])).toEqual([['A', 100], ['B', 100], ['C', 100]]);
    expect(resultSectionsFor('bh').every(s => s.maxPoints === null)).toBe(true);
    expect(parsePoints('92,5')).toBe(92.5);
    expect(parsePoints(' ')).toBeNull();
    expect(Number.isNaN(parsePoints('9x') as number)).toBe(true);
    expect(validateResult({ sections: [{ key: 'A', label: 'F', points: 101, maxPoints: 100, passed: null }] })).toBe('points');
    expect(validateResult({ sections: [], placement: 0 })).toBe('placement');
    expect(canEnterResult('done') && canEnterResult('published') && !canEnterResult('draft') && !canEnterResult('cancelled')).toBe(true);
    expect(resultSnapshot({ entryId: 'e', examId: 'x', enteredByUserId: null, sections: [{ key: 'A', label: 'F', points: 92, maxPoints: 100, passed: null }],
      totalPoints: 92, maxPoints: 100, rating: 'SG', passed: true, placement: 2, notes: 'n', state: 'accepted', updatedAtMs: 1 }))
      .toEqual({ sections: [{ key: 'A', label: 'F', points: 92, maxPoints: 100, passed: null }], total_points: 92, max_points: 100, rating: 'SG', passed: true, placement: 2 });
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
