import { classById, exerciseById } from './catalog';
import type { RingData } from './model';

export interface ExerciseAverage { exerciseId: string; avgPct: number; avgGrade: number | null; count: number }

/** Schnitt je Übung und Klasse seit sinceMs, schwächste Übung zuerst. */
export function exerciseAverages(sessions: readonly RingData[], sinceMs = 0): { classId: string; rows: ExerciseAverage[] }[] {
  const byClass = new Map<string, Map<string, { pct: number; grade: number; grades: number; count: number }>>();
  for (const s of sessions) {
    if (Date.parse(s.startedAt) < sinceMs) continue;
    const cls = classById(s.classId);
    if (!cls) continue;
    const map = byClass.get(cls.id) ?? new Map();
    for (const r of s.results) {
      const ex = exerciseById(cls, r.exerciseId);
      if (!ex || ex.maxPoints <= 0) continue;
      const a = map.get(ex.id) ?? { pct: 0, grade: 0, grades: 0, count: 0 };
      a.pct += r.points / ex.maxPoints; a.count++;
      if (r.grade != null) { a.grade += r.grade; a.grades++; }
      map.set(ex.id, a);
    }
    byClass.set(cls.id, map);
  }
  return [...byClass.entries()].filter(([, m]) => m.size > 0).map(([classId, m]) => ({
    classId,
    rows: [...m.entries()].map(([exerciseId, a]) => ({
      exerciseId, count: a.count, avgPct: a.pct / a.count,
      avgGrade: a.grades ? Math.round((a.grade / a.grades) * 10) / 10 : null,
    })).sort((x, y) => x.avgPct - y.avgPct),
  }));
}
