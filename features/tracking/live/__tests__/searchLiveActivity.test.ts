import { SEARCH_ACTIVITY_MIN_INTERVAL_MS, startSearchActivity, stopSearchActivity, updateSearchActivity } from '../searchLiveActivity';

jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
const mockStartActivity = jest.fn((..._a: unknown[]): string => 'act-1');
const mockUpdateActivity = jest.fn();
const mockStopActivity = jest.fn();
jest.mock('expo-live-activity', () => ({
  startActivity: (...a: unknown[]) => mockStartActivity(...a),
  updateActivity: (...a: unknown[]) => mockUpdateActivity(...a),
  stopActivity: (...a: unknown[]) => mockStopActivity(...a),
}));
const startActivity = mockStartActivity, updateActivity = mockUpdateActivity, stopActivity = mockStopActivity;

describe('searchLiveActivity', () => {
  beforeEach(() => { stopSearchActivity(); jest.clearAllMocks(); });

  it('startet einmal, drosselt Updates und beendet idempotent', () => {
    startSearchActivity({ title: 'A', subtitle: '1' });
    startSearchActivity({ title: 'A', subtitle: '1' });
    expect(startActivity).toHaveBeenCalledTimes(1);

    const t0 = Date.now();
    updateSearchActivity({ title: 'A', subtitle: '2' }, t0 + 1000);
    expect(updateActivity).not.toHaveBeenCalled();
    updateSearchActivity({ title: 'A', subtitle: '2' }, t0 + SEARCH_ACTIVITY_MIN_INTERVAL_MS + 10);
    expect(updateActivity).toHaveBeenCalledWith('act-1', { title: 'A', subtitle: '2' });
    updateSearchActivity({ title: 'A', subtitle: '2' }, t0 + 3 * SEARCH_ACTIVITY_MIN_INTERVAL_MS);
    expect(updateActivity).toHaveBeenCalledTimes(1);

    stopSearchActivity({ title: 'Ende', subtitle: 'x' });
    stopSearchActivity();
    expect(stopActivity).toHaveBeenCalledTimes(1);
    updateSearchActivity({ title: 'B', subtitle: '3' }, t0 + 10 * SEARCH_ACTIVITY_MIN_INTERVAL_MS);
    expect(updateActivity).toHaveBeenCalledTimes(1);
  });

  it('wirft nie, wenn die Bibliothek scheitert', () => {
    startActivity.mockImplementationOnce(() => { throw new Error('kaputt'); });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() => startSearchActivity({ title: 'A', subtitle: '1' })).not.toThrow();
    expect(() => updateSearchActivity({ title: 'A', subtitle: '2' })).not.toThrow();
    expect(() => stopSearchActivity()).not.toThrow();
    warn.mockRestore();
  });
});
