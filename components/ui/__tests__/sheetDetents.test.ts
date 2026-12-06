import { detentAfterSwipe, detentAfterTap } from '../sheetDetents';

describe('Panelhöhen', () => {
  it('Wischen hoch vergrössert, runter verkleinert, an den Enden bleibt es', () => {
    expect(detentAfterSwipe('small', -80)).toBe('medium');
    expect(detentAfterSwipe('medium', -80)).toBe('large');
    expect(detentAfterSwipe('large', -80)).toBe('large');
    expect(detentAfterSwipe('large', 80)).toBe('medium');
    expect(detentAfterSwipe('medium', 80)).toBe('small');
    expect(detentAfterSwipe('small', 80)).toBe('small');
  });
  it('kleine Bewegungen ändern nichts', () => {
    expect(detentAfterSwipe('medium', 20)).toBe('medium');
    expect(detentAfterSwipe('medium', -20)).toBe('medium');
  });
  it('Tippen wechselt mittel ↔ gross, klein öffnet auf mittel', () => {
    expect(detentAfterTap('medium')).toBe('large');
    expect(detentAfterTap('large')).toBe('medium');
    expect(detentAfterTap('small')).toBe('medium');
  });
});
