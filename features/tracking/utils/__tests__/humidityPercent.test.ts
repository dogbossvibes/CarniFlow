import { humidityPercent } from '@/features/tracking/utils/humidityPercent';

it('rundet MET-Werte mit Nachkommastelle auf ganze Prozent (Server-Spalte integer)', () => {
  expect(humidityPercent(81.3)).toBe(81);
  expect(humidityPercent(76.2)).toBe(76);
  expect(humidityPercent(97.6)).toBe(98);
  expect(humidityPercent(72)).toBe(72);
  expect(humidityPercent('64.5')).toBe(65);
});

it('ungültig/fehlend → null, ausserhalb 0–100 begrenzt', () => {
  expect(humidityPercent(null)).toBeNull();
  expect(humidityPercent(undefined)).toBeNull();
  expect(humidityPercent(NaN)).toBeNull();
  expect(humidityPercent('')).toBeNull();
  expect(humidityPercent('abc')).toBeNull();
  expect(humidityPercent(100.4)).toBe(100);
  expect(humidityPercent(-1)).toBe(0);
});
