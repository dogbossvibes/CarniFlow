/* eslint-disable import/first */
// Uhrzeit/Datum der anderen Änderung im Steckbrief-Hinweis (Ortszeit).
jest.mock('@/i18n', () => ({ getLocale: () => 'de' }));
import { formatCareChangedAt } from '../careChangedAt';

const t = (key: string, params?: Record<string, string | number>) => `${key}(${Object.entries(params ?? {}).map(([k, v]) => `${k}=${v}`).join(',')})`;
const now = new Date(2026, 11, 2, 18, 0);
const iso = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m, d, h, min).toISOString();

describe('formatCareChangedAt', () => {
  it('shows only the time on the same day', () => {
    expect(formatCareChangedAt(iso(2026, 11, 2, 14, 32), t, 'de', now)).toBe('care.changedAtTime(time=14:32)');
  });
  it('adds the date on another day of the same year, per language', () => {
    const changed = iso(2026, 10, 28, 14, 32);
    expect(formatCareChangedAt(changed, t, 'de', now)).toBe('care.changedAtDate(date=28.11.,time=14:32)');
    expect(formatCareChangedAt(changed, t, 'gsw', now)).toBe('care.changedAtDate(date=28.11.,time=14:32)');
    expect(formatCareChangedAt(changed, t, 'en', now)).toBe('care.changedAtDate(date=28/11,time=14:32)');
    expect(formatCareChangedAt(changed, t, 'fr', now)).toBe('care.changedAtDate(date=28.11,time=14:32)');
    expect(formatCareChangedAt(changed, t, 'it', now)).toBe('care.changedAtDate(date=28/11,time=14:32)');
  });
  it('treats yesterday evening as another day, even only hours ago', () => {
    expect(formatCareChangedAt(iso(2026, 11, 1, 23, 50), t, 'de', now)).toBe('care.changedAtDate(date=01.12.,time=23:50)');
  });
  it('adds the year when the change was in another year', () => {
    expect(formatCareChangedAt(iso(2025, 11, 28, 14, 32), t, 'de', now)).toBe('care.changedAtDate(date=28.12.2025,time=14:32)');
  });
  it('returns null without a valid timestamp, so the old text without time is used', () => {
    expect(formatCareChangedAt(null, t, 'de', now)).toBeNull();
    expect(formatCareChangedAt(undefined, t, 'de', now)).toBeNull();
    expect(formatCareChangedAt('v2', t, 'de', now)).toBeNull();
  });
});
