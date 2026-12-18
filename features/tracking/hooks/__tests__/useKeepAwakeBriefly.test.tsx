import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { LIEGEZEIT_KEEP_AWAKE_MS, useKeepAwakeBriefly } from '../useKeepAwakeBriefly';

const mockActivate = jest.fn(async (_tag?: string) => {});
const mockDeactivate = jest.fn(async (_tag?: string) => {});
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: (tag?: string) => mockActivate(tag),
  deactivateKeepAwake: (tag?: string) => mockDeactivate(tag),
}));

function Screen() { useKeepAwakeBriefly('liegezeit', LIEGEZEIT_KEEP_AWAKE_MS); return null; }
function render(): ReactTestRenderer { let r!: ReactTestRenderer; act(() => { r = TestRenderer.create(<Screen />); }); return r; }

beforeEach(() => { jest.useFakeTimers(); mockActivate.mockClear(); mockDeactivate.mockClear(); });
afterEach(() => { jest.useRealTimers(); });

it('Liegezeit: Bildschirm bleibt 2 Minuten wach, danach sperrt das Handy wieder normal', () => {
  render();
  expect(LIEGEZEIT_KEEP_AWAKE_MS).toBe(120_000);
  expect(mockActivate).toHaveBeenCalledWith('liegezeit');
  jest.advanceTimersByTime(119_000);
  expect(mockDeactivate).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1_000);
  expect(mockDeactivate).toHaveBeenCalledWith('liegezeit');
  expect(mockDeactivate).toHaveBeenCalledTimes(1);
});

it('Verlassen vor Ablauf hebt die Sperre sofort auf, nur einmal', () => {
  const r = render();
  jest.advanceTimersByTime(30_000);
  act(() => { r.unmount(); });
  expect(mockDeactivate).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(200_000);
  expect(mockDeactivate).toHaveBeenCalledTimes(1);
});
