import { NEWBIE_PROGRESS_SESSIONS, progressSessionsFor } from '@/features/subscription/progressPreview';

describe('progressSessionsFor', () => {
  const list = ['neu', 'b', 'c', 'd', 'alt'];
  it('Newbie: nur die neuesten 3', () => {
    expect(NEWBIE_PROGRESS_SESSIONS).toBe(3);
    expect(progressSessionsFor(list, false)).toEqual(['neu', 'b', 'c']);
  });
  it('Active: alle, Reihenfolge unverändert', () => {
    expect(progressSessionsFor(list, true)).toEqual(list);
  });
  it('weniger als 3 Trainings: alle, auch für Newbie', () => {
    expect(progressSessionsFor(['a', 'b'], false)).toEqual(['a', 'b']);
  });
  it('verändert die Eingabe nicht', () => {
    const input = [...list];
    progressSessionsFor(input, false);
    expect(input).toEqual(list);
  });
});
