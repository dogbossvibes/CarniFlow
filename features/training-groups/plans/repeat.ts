// Wiederkehrende Trainingstage (Trainer Hub Stufe 4): weitere Termine im gleichen Rhythmus.
// Reine Logik, kein React. Lokale Kalenderrechnung, damit 18:00 auch nach der
// Zeitumstellung 18:00 bleibt.

export const REPEAT_OPTIONS = ['none', 'w4', 'w8', 'w12', 'b4'] as const;
export type RepeatOption = typeof REPEAT_OPTIONS[number];

const RULE: Record<RepeatOption, { everyDays: number; count: number }> = {
  none: { everyDays: 7, count: 1 },
  w4: { everyDays: 7, count: 4 },
  w8: { everyDays: 7, count: 8 },
  w12: { everyDays: 7, count: 12 },
  b4: { everyDays: 14, count: 4 },
};

/** Alle Startzeiten inklusive der ersten (ms). */
export function repeatStarts(firstMs: number, option: RepeatOption): number[] {
  const { everyDays, count } = RULE[option];
  const first = new Date(firstMs);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(first);
    d.setDate(first.getDate() + i * everyDays);
    return d.getTime();
  });
}
