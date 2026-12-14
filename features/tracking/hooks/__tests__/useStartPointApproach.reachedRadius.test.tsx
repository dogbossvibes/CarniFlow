// Feldmeldung 14.12. (Android): Ansatz wurde bei der Absuche erst sehr spät «erreicht».
// Wiedergabe einer typischen Stand-Situation: Hundeführer steht am Ansatz, die Ortung pendelt
// mit ±5 m zwischen 3,8 und 4,9 m Abstand zum gespeicherten Ansatz (beim Legen selbst ±5 m).
import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { useStartPointApproach, type StartApproach, type ApproachFixEvent } from '@/features/tracking/hooks/useStartPointApproach';

const START = { lat: 47.0, lng: 8.0 };
const M_PER_DEG_LAT = 111_320;
const T0 = 1_800_000_000_000;

type Fix = { lat: number; lng: number; accuracy: number | null; t: number };
const north = (m: number, i: number, accuracy = 5): Fix =>
  ({ lat: START.lat + m / M_PER_DEG_LAT, lng: START.lng, accuracy, t: T0 + i * 1000 });

function replay(fixes: Fix[], startAccuracyM: number | null | undefined) {
  let latest: StartApproach | null = null;
  const events: ApproachFixEvent[] = [];
  const Probe = ({ liveFix }: { liveFix: Fix | null }) => {
    latest = useStartPointApproach({ active: true, start: START, liveFix, startAccuracyM,
      onDiagnostic: e => events.push(e) });
    return null;
  };
  let r: ReactTestRenderer;
  act(() => { r = TestRenderer.create(<Probe liveFix={null} />); });
  const history: StartApproach[] = [];
  for (const f of fixes) {
    jest.setSystemTime(f.t + 300);   // Fix kommt 0,3 s nach Messung an
    act(() => { r.update(<Probe liveFix={f} />); });
    history.push(latest!);
  }
  act(() => { r.unmount(); });
  return { history, events };
}

beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(T0); });
afterEach(() => { jest.useRealTimers(); });

const standing = [4.2, 4.9, 3.8, 4.6, 4.8, 4.1, 4.7, 4.4, 3.9, 4.9].map((d, i) => north(d, i));

describe('useStartPointApproach — «erreicht»-Kreis mit Ansatz-Genauigkeit', () => {
  it('am Ansatz stehend: nach zwei Fixes erreicht', () => {
    const { history } = replay(standing, 5);
    expect(history[0].armed).toBe(false);
    expect(history[1].armed).toBe(true);
    expect(history.at(-1)!.phase).toBe('at_start');
    expect(history.every(h => h.phase !== 'departed_start')).toBe(true);   // Pendeln ist keine Abbewegung
  });

  it('ohne Ansatz-Genauigkeit (und mit dem alten Kreis) wäre dieselbe Situation nie «erreicht»', () => {
    // Schon ohne Ansatz-Genauigkeit (4,25 m) nie zwei Fixes in Folge im Kreis — mit dem alten 3,5-m-Kreis erst recht nicht.
    const { history } = replay(standing, null);
    expect(history.every(h => !h.armed)).toBe(true);
  });

  it('Diagnose enthält Fix-Alter und verwendeten Kreis', () => {
    const { events } = replay(standing.slice(0, 2), 5);
    expect(events).toHaveLength(2);
    expect(events[0].ageMs).toBe(300);
    expect(events[0].reachedRadiusM).toBeCloseTo(2.5 + 0.35 * Math.hypot(5, 5), 6);
  });

  it('Abbewegung erst nach zwei Fixes ausserhalb Kreis + 1,5 m', () => {
    const r = 2.5 + 0.35 * Math.hypot(5, 5);   // ≈ 4,97 m
    const fixes = [north(4.0, 0), north(4.5, 1), north(r + 1.0, 2), north(4.6, 3),
      north(r + 1.6, 4), north(r + 2.5, 5)];
    const { history } = replay(fixes, 5);
    expect(history[1].armed).toBe(true);
    expect(history.slice(0, 5).every(h => h.phase !== 'departed_start')).toBe(true);
    expect(history[5].phase).toBe('departed_start');
  });

  it('ungenaue Fixes (> 12 m) zählen weiterhin nie', () => {
    const { history } = replay([0.5, 0.8, 0.4].map((d, i) => north(d, i, 14)), 5);
    expect(history.every(h => !h.armed)).toBe(true);
  });

  it('veraltete Fixes (> 5 s) zählen weiterhin nie', () => {
    let latest: StartApproach | null = null;
    const Probe = ({ liveFix }: { liveFix: Fix | null }) => {
      latest = useStartPointApproach({ active: true, start: START, liveFix, startAccuracyM: 5 });
      return null;
    };
    let r: ReactTestRenderer;
    act(() => { r = TestRenderer.create(<Probe liveFix={null} />); });
    for (const f of [north(1, 0), north(1, 1)]) {
      jest.setSystemTime(f.t + 6000);
      act(() => { r.update(<Probe liveFix={f} />); });
    }
    expect(latest!.armed).toBe(false);
    act(() => { r.unmount(); });
  });
});
