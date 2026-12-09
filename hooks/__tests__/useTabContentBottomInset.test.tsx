import TestRenderer, { act } from 'react-test-renderer';
import { useTabContentBottomInset } from '../useTabContentBottomInset';

let mockFabBottom = 104;
let mockUnitId: string | null = null;
let mockTracks: unknown[] = [];
jest.mock('@/hooks/useFabBottom', () => ({ useFabBottom: () => mockFabBottom }));
jest.mock('@/stores/activeTraining', () => ({ useActiveTraining: () => ({ unitId: mockUnitId }) }));
jest.mock('@/features/tracking/hooks/useActiveFaehrte', () => ({ useActiveFaehrtenList: () => mockTracks }));

function value(minimum?: number): number {
  let out = -1;
  function Probe() { out = useTabContentBottomInset(minimum); return null; }
  act(() => { TestRenderer.create(<Probe />); });
  return out;
}

describe('useTabContentBottomInset', () => {
  beforeEach(() => { mockFabBottom = 104; mockUnitId = null; mockTracks = []; });

  it('keeps the previous 120 pt spacing without a live bar (iOS tab bar 88)', () => {
    expect(value()).toBe(120);
  });

  it('adds room for the «aktive Fährte» bar so the last card is not covered', () => {
    mockTracks = [{ id: 'a' }];
    expect(value()).toBe(104 + 76 + 16);
  });

  it('adds room for the running-training bar too', () => {
    mockUnitId = 'unit-1';
    expect(value()).toBe(196);
  });

  it('respects a larger minimum and a taller Android tab bar', () => {
    expect(value(140)).toBe(140);
    mockFabBottom = 130;
    expect(value()).toBe(146);
  });
});
