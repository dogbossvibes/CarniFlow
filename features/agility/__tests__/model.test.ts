import {
  addFault, bestPerWeek, bestRun, clampTimeMs, faultHotspots, formatRunTime, formatTenths, isClean, newRun,
  parseAgilityData, parseRun, removeFault, runsSince, sessionDurationS, statsFor, summaryLines, type AgilityRun,
} from '../model';

const run = (over: Partial<AgilityRun>): AgilityRun => ({ ...newRun('r', 'course', '2026-12-12T10:00:00.000Z'), timeMs: 32480, ...over });

describe('Agility-Modell', () => {
  it('Zeit: Hundertstel, Komma je Sprache, über einer Minute mit Minuten', () => {
    expect(formatRunTime(32480)).toBe('32,48');
    expect(formatRunTime(32480, 'en')).toBe('32.48');
    expect(formatRunTime(5)).toBe('0,01');
    expect(formatRunTime(62300)).toBe('1:02,30');
    expect(formatTenths(35840)).toBe('35,8');
    expect(clampTimeMs(-3)).toBe(0);
    expect(clampTimeMs(32484)).toBe(32480);
    expect(clampTimeMs(99 * 60_000)).toBe(30 * 60_000);
  });

  it('Fehler zählen und zurücknehmen, Ort bleibt am richtigen Fehler', () => {
    let r = newRun('a', 'course', 't');
    r = addFault(r, 'fault', 'seesaw');
    r = addFault(r, 'refusal', 'tunnel');
    r = addFault(r, 'fault');
    r = addFault(r, 'weave');
    expect([r.faults, r.refusals, r.weaveFaults]).toEqual([2, 1, 1]);
    expect(r.marks.map(m => m.spot)).toEqual(['seesaw', 'tunnel', null, 'weave']);
    r = removeFault(r, 'fault');
    expect(r.faults).toBe(1);
    expect(r.marks.map(m => `${m.kind}:${m.spot}`)).toEqual(['fault:seesaw', 'refusal:tunnel', 'weave:weave']);
    expect(removeFault(newRun('b', 'course', 't'), 'refusal').refusals).toBe(0);
  });

  it('fehlerfrei, Bestzeit ohne disqualifizierte Läufe', () => {
    const runs = [run({ id: '1', timeMs: 34120, faults: 1 }), run({ id: '2', timeMs: 30000, disqualified: true }), run({ id: '3', timeMs: 31900 })];
    expect(isClean(runs[2])).toBe(true);
    expect(isClean(runs[1])).toBe(false);
    expect(bestRun(runs)?.id).toBe('3');
    expect(bestRun(runs, 'sequence')).toBeNull();
    const s = statsFor(runs);
    expect(s).toMatchObject({ runs: 3, clean: 1, cleanPct: 33, bestTimeMs: 31900 });
    expect(statsFor([]).cleanPct).toBeNull();
  });

  it('Fehlerorte zählen, absteigend', () => {
    const runs = [
      run({ marks: [{ kind: 'fault', spot: 'seesaw' }, { kind: 'fault', spot: 'seesaw' }, { kind: 'refusal', spot: 'tunnel' }] }),
      run({ marks: [{ kind: 'fault', spot: 'seesaw' }, { kind: 'fault', spot: null }] }),
    ];
    expect(faultHotspots(runs)).toEqual([
      { spot: 'seesaw', kind: 'fault', count: 3 },
      { spot: 'tunnel', kind: 'refusal', count: 1 },
    ]);
  });

  it('Bestzeit je Woche (ganze Parcours bevorzugt) und Zeitraum', () => {
    const runs = [
      run({ startedAt: '2026-11-17T10:00:00Z', timeMs: 35800 }),
      run({ startedAt: '2026-11-18T10:00:00Z', timeMs: 36500 }),
      run({ startedAt: '2026-12-08T10:00:00Z', timeMs: 31900 }),
      run({ startedAt: '2026-12-09T10:00:00Z', timeMs: 9000, mode: 'obstacle' }),
    ];
    const weeks = bestPerWeek(runs);
    expect(weeks.map(w => [w.week, w.bestMs])).toEqual([[47, 35800], [50, 31900]]);
    expect(runsSince(runs, 30, Date.parse('2026-12-12T12:00:00Z'))).toHaveLength(4);
    expect(runsSince(runs, 7, Date.parse('2026-12-12T12:00:00Z'))).toHaveLength(2);
  });

  it('liest gespeicherte Daten tolerant und verwirft Unbrauchbares', () => {
    expect(parseAgilityData(null)).toBeNull();
    expect(parseAgilityData({ dogId: 'd' })).toBeNull();
    const data = parseAgilityData({ dogId: 'd', startedAt: 's', extra: 1, runs: [
      { id: 'x', startedAt: 't', timeMs: 12345, faults: 2.4, refusals: -1, mode: 'warp', marks: [{ kind: 'fault', spot: 'moon' }, { kind: 'nope' }], note: '  ' },
      { id: '', startedAt: 't' },
    ] });
    expect(data?.runs).toHaveLength(1);
    expect(data?.runs[0]).toMatchObject({ timeMs: 12350, faults: 2, refusals: 0, mode: 'course', note: null, videoUrl: null, marks: [{ kind: 'fault', spot: null }] });
    expect(parseRun({ id: 'a', startedAt: 't', disqualified: 'yes' })?.disqualified).toBe(false);
  });

  it('Dauer und Zusammenfassung für die Trainingsdoku', () => {
    expect(sessionDurationS({ startedAt: '2026-12-12T10:00:00Z', endedAt: '2026-12-12T10:18:30Z' })).toBe(1110);
    expect(sessionDurationS({ startedAt: 'kaputt', endedAt: null })).toBe(0);
    const t = (k: string, p?: Record<string, string | number>) => `${k}${p ? JSON.stringify(p) : ''}`;
    const text = summaryLines([run({ timeMs: 34120, faults: 1, marks: [{ kind: 'fault', spot: 'seesaw' }] }), run({ timeMs: 31900, note: 'gut' })], t);
    expect(text.split('\n')).toEqual([
      'summaryHead{"count":2,"clean":1,"best":"31,90"}',
      '1. 34,12 s · mode.course · faultsN{"count":1} (spot.seesaw)',
      '2. 31,90 s · mode.course · clean · gut',
    ]);
    expect(summaryLines([], t)).toBe('');
  });
});
