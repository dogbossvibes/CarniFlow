import { classById } from '../catalog';
import {
  countingResults, gradeFor, isComplete, mondioResult, obedienceResult, parseRingData, promotionProgress,
  putResult, statsFor, summaryLines, totals, type RingData,
} from '../model';
import { exerciseAverages } from '../progress';

const ob1 = classById('ob-1')!;
const mr1 = classById('mr-1')!;
const base = (over: Partial<RingData> = {}): RingData => ({
  v: 1, sport: 'obedience', rulebook: 'ch', classId: 'ob-1', mode: 'mock', dogId: 'd1',
  startedAt: '2026-12-10T10:00:00.000Z', endedAt: null, results: [], ...over,
});
const t = (k: string, p?: Record<string, string | number>) => `${k}${p ? JSON.stringify(p) : ''}`;

describe('parseRingData', () => {
  it('liest gültige Daten und rechnet Punkte aus Note × Koeffizient neu', () => {
    const d = parseRingData({ ...base(), results: [{ exerciseId: 'ob-1-2', grade: 8.5, points: 999, tags: ['creeping', 'xx'], note: ' ok ' }] });
    expect(d?.results).toEqual([{ exerciseId: 'ob-1-2', grade: 8.5, points: 34, tags: ['creeping'], note: 'ok' }]);
  });

  it('verwirft ungültige Noten und fremde Übungen, behält den Rest', () => {
    const d = parseRingData({ ...base(), results: [
      { exerciseId: 'ob-1-2', grade: 4.5 }, { exerciseId: 'mr-1-heel', grade: 8 }, { exerciseId: 'ob-1-4', grade: 10 },
    ] });
    expect(d?.results.map(r => r.exerciseId)).toEqual(['ob-1-4']);
  });

  it('Mondioring: Punkte auf 0 bis Höchstpunkte und halbe Punkte begrenzt', () => {
    const d = parseRingData({ ...base({ sport: 'mondioring', classId: 'mr-1' }), results: [
      { exerciseId: 'mr-1-send', points: 14 }, { exerciseId: 'mr-1-heel', points: 4.3 },
    ] });
    expect(d?.results.map(r => r.points)).toEqual([12, 4.5]);
  });

  it('unbekannte Version, Klasse oder Sparte → null (nichts wird umgedeutet)', () => {
    expect(parseRingData({ ...base(), v: 2 })).toBeNull();
    expect(parseRingData({ ...base(), classId: 'ob-9' })).toBeNull();
    expect(parseRingData({ ...base(), sport: 'mondioring' })).toBeNull();
  });

  it('je Übung zählt das letzte Ergebnis', () => {
    const d = parseRingData({ ...base(), results: [{ exerciseId: 'ob-1-2', grade: 6 }, { exerciseId: 'ob-1-2', grade: 9 }] });
    expect(d?.results).toHaveLength(1);
    expect(d?.results[0].grade).toBe(9);
  });
});

describe('Punkte und Qualifikation', () => {
  const full = (grade: number) => ob1.exercises.reduce((d, e) => putResult(d, obedienceResult(e, grade)), base());

  it('ganzes Programm mit Note 8 = 256 = Vorzüglich', () => {
    const d = full(8);
    expect(isComplete(d)).toBe(true);
    expect(totals(d)).toEqual({ points: 256, max: 320 });
    expect(gradeFor(ob1, 256)?.key).toBe('excellent');
    expect(gradeFor(ob1, 223.5)?.key).toBe('good');
    expect(gradeFor(ob1, 191.5)).toBeNull();
  });

  it('unvollständig zählt als Teilergebnis', () => {
    const d = putResult(base(), obedienceResult(ob1.exercises[1], 8.5));
    expect(isComplete(d)).toBe(false);
    expect(totals(d)).toEqual({ points: 34, max: 40 });
  });

  it('Mondioring Kat. I: nur der beste Sprung zählt, ganzes Programm = 200', () => {
    let d = base({ sport: 'mondioring', classId: 'mr-1' });
    for (const e of mr1.exercises) d = putResult(d, mondioResult(e, e.maxPoints));
    d = putResult(d, mondioResult(mr1.exercises.find(e => e.id === 'mr-1-long')!, 10));
    expect(countingResults(mr1, d.results).filter(r => r.exerciseId.match(/palisade|hurdle|long/))).toHaveLength(1);
    expect(totals(d)).toEqual({ points: 200, max: 200 });
    expect(isComplete(d)).toBe(true);
  });

  it('Mondioring Kat. I ohne Sprung ist nicht vollständig', () => {
    let d = base({ sport: 'mondioring', classId: 'mr-1' });
    for (const e of mr1.exercises.filter(x => !x.jumpChoice)) d = putResult(d, mondioResult(e, e.maxPoints));
    expect(isComplete(d)).toBe(false);
  });
});

describe('Auswertung', () => {
  it('letzte und beste Probe-Prüfung, schwächste Übung, häufigster Grund', () => {
    const a = ob1.exercises.reduce((d, e) => putResult(d, obedienceResult(e, e.id === 'ob-1-6' ? 6 : 8, e.id === 'ob-1-6' ? ['creeping'] : [])), base());
    const b = ob1.exercises.reduce((d, e) => putResult(d, obedienceResult(e, 9)), base({ startedAt: '2026-12-11T10:00:00.000Z' }));
    const c = putResult(base({ mode: 'exercises', startedAt: '2026-12-12T10:00:00.000Z' }), obedienceResult(ob1.exercises[5], 6.5, ['creeping']));
    const st = statsFor([c, b, a], 'ob-1', 0);
    expect(st.lastMock?.points).toBe(288);
    expect(st.bestMock?.points).toBe(288);
    expect(st.weakest?.exerciseId).toBe('ob-1-6');
    expect(st.weakest?.avgGrade).toBe(7.2);   // (6 + 9 + 6.5) / 3 = 7.17
    expect(st.topTag).toEqual({ tag: 'creeping', count: 2 });
  });

  it('andere Klasse zählt nicht mit', () => {
    const d = putResult(base({ classId: 'ob-2' }), obedienceResult(classById('ob-2')!.exercises[0], 5));
    expect(statsFor([d], 'ob-1').scored).toBe(0);
  });

  it('Aufstieg nach Prüfungsbuch: nur passende Stufe mit genug Punkten, ohne gelöschte', () => {
    const exams = [
      { exam_type: 'mondioring', exam_level: '1', total_points: 172, deleted_at: null },
      { exam_type: 'mondioring', exam_level: '1', total_points: 150, deleted_at: null },
      { exam_type: 'mondioring', exam_level: '1', total_points: 190, deleted_at: '2026-01-01' },
      { exam_type: 'obedience', exam_level: '1', total_points: 300, deleted_at: null },
    ];
    expect(promotionProgress(mr1, exams)).toEqual({ have: 1, need: 2, minPoints: 160 });
    expect(promotionProgress(classById('mr-3')!, exams)).toBeNull();
  });

  it('Schnitt je Übung, schwächste zuerst', () => {
    const d = putResult(putResult(base(), obedienceResult(ob1.exercises[0], 10)), obedienceResult(ob1.exercises[1], 6));
    const avg = exerciseAverages([d]);
    expect(avg[0].rows.map(r => r.exerciseId)).toEqual(['ob-1-2', 'ob-1-1']);
  });
});

describe('Text für die Trainingsdoku', () => {
  it('eine Zeile je Übung in Programmreihenfolge, mit Grund, Notiz und Total', () => {
    let d = base({ mode: 'exercises' });
    d = putResult(d, obedienceResult(ob1.exercises[5], 6.5, ['creeping'], 'Sitz zu Platz'));
    d = putResult(d, obedienceResult(ob1.exercises[1], 8.5));
    const text = summaryLines(d, t, 'de');
    const lines = text.split('\n');
    expect(lines[0]).toBe('summaryHead{"cls":"Klasse 1"}');
    expect(lines[1]).toBe('• Freifolge: summaryGrade{"grade":"8.5","points":"34/40"}');
    expect(lines[2]).toBe('• Distanzkontrolle: summaryGrade{"grade":"6.5","points":"26/40"} · tag.creeping, Sitz zu Platz');
    expect(lines[3]).toBe('summaryPartial{"points":"60","max":80}');
  });

  it('leeres Training → leerer Text', () => {
    expect(summaryLines(base(), t, 'de')).toBe('');
  });
});
