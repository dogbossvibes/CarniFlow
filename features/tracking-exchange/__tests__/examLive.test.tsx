import React from 'react';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { othersPresent, parseSignal, useExamLive } from '../groups/examLive';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.useFakeTimers();
const X = '90000000-0000-4000-8000-000000000001', ME = 'a1111111-1111-4111-8111-111111111111', BEA = 'b2222222-2222-4222-8222-222222222222';
const F = 'f0000000-0000-4000-8000-000000000001';

it('liest Signale streng und ohne Inhalte', () => {
  expect(parseSignal({ examId: X, area: 'ground', atMs: 5, byUserId: BEA, fields: [1] }, X)).toEqual({ examId: X, area: 'ground', atMs: 5, byUserId: BEA });
  expect(parseSignal({ examId: 'other', area: 'ground' }, X)).toBeNull();
  expect(parseSignal({ examId: X, area: 'secret' }, X)).toBeNull();
  expect(parseSignal(null, X)).toBeNull();
  expect(parseSignal({ examId: X, area: 'exam', byUserId: 'x' }, X)?.byUserId).toBeNull();
});

it('Anwesende ohne mich, je Person einmal, Feld wenn vorhanden', () => {
  expect(othersPresent({ a: [{ userId: ME }], b: [{ userId: BEA }, { userId: BEA, fieldId: F }], c: [{ userId: 'kaputt' }] }, ME))
    .toEqual([{ userId: BEA, fieldId: F }]);
});

it('abonniert den privaten Kanal, bündelt Signale, meldet Anwesenheit und räumt auf', () => {
  const handlers: Record<string, (p: unknown) => void> = {};
  let state: Record<string, unknown[]> = {};
  const track = jest.fn(async () => 'ok');
  type Ch = { on: (t: string, f: { event: string }, cb: (p: unknown) => void) => Ch; subscribe: (cb: (s: string) => void) => Ch;
    track: typeof track; presenceState: () => Record<string, unknown[]> };
  const channel: Ch = {
    on: jest.fn((type: string, filter: { event: string }, cb: (p: unknown) => void): Ch => { handlers[`${type}:${filter.event}`] = cb; return channel; }),
    subscribe: jest.fn((cb: (s: string) => void): Ch => { cb('SUBSCRIBED'); return channel; }),
    track, presenceState: () => state,
  };
  const client = { channel: jest.fn(() => channel), removeChannel: jest.fn() } as never as { channel: jest.Mock; removeChannel: jest.Mock };
  const onSignal = jest.fn();
  let out: { present: unknown[]; live: boolean } = { present: [], live: false };
  function Probe({ fieldId }: { fieldId: string | null }) { out = useExamLive(X, ME, onSignal, fieldId, client); return null; }
  let tree!: ReactTestRenderer;
  act(() => { tree = renderer.create(<Probe fieldId={null} />); });
  expect(client.channel).toHaveBeenCalledWith(`exam:${X}`, { config: { private: true, presence: { key: ME } } });
  expect(out.live).toBe(true);
  expect(track).toHaveBeenCalledWith({ userId: ME, fieldId: null });
  act(() => {
    handlers['broadcast:changed']({ payload: { examId: X, area: 'exam', atMs: 1, byUserId: BEA } });
    handlers['broadcast:changed']({ payload: { examId: X, area: 'ground', atMs: 2, byUserId: BEA } });
    jest.advanceTimersByTime(500);
  });
  expect(onSignal).toHaveBeenCalledTimes(1);
  expect(onSignal).toHaveBeenCalledWith({ examId: X, area: 'ground', atMs: 2, byUserId: BEA });
  state = { b: [{ userId: BEA, fieldId: F }] };
  act(() => { handlers['presence:sync']({}); });
  expect(out.present).toEqual([{ userId: BEA, fieldId: F }]);
  act(() => { tree.update(<Probe fieldId={F} />); });
  expect(track).toHaveBeenLastCalledWith({ userId: ME, fieldId: F });
  act(() => { tree.unmount(); });
  expect(client.removeChannel).toHaveBeenCalledWith(channel);
});

it('ohne Realtime im Client passiert nichts', () => {
  let out: { live: boolean } = { live: true };
  function Probe() { out = useExamLive(X, ME, jest.fn(), null, {}); return null; }
  act(() => { renderer.create(<Probe />); });
  expect(out.live).toBe(false);
});
