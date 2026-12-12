// Reine Datumslogik für DateField (Schnellwahl-Chips + Monatskalender).
// Bewusst ohne React, damit sie einzeln getestet werden kann.
// Alle Vergleiche laufen auf Kalendertagen in lokaler Zeit, nie auf Millisekunden:
// `maximumDate={new Date()}` soll den ganzen heutigen Tag erlauben.

export type QuickMode = 'past' | 'future' | 'none';
export type QuickKey = 'today' | 'yesterday' | 'dayBefore' | 'tomorrow';

/**
 * Ungültige Daten (z. B. aus beschädigten oder sehr alten Einträgen) wie «leer» behandeln.
 * Intl wirft bei `new Date(NaN)` einen RangeError; das Feld darf daran nie abstürzen.
 * Der gespeicherte Wert bleibt unangetastet – es wird nur nichts Falsches angezeigt.
 */
export function validDateOrNull(d: Date | null | undefined): Date | null {
  return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
}

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function addDays(d: Date, days: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
}

/**
 * Neuer Tag, aber Uhrzeit von `base` behalten. So verhält sich auch der native Picker:
 * Felder, die Datum und Zeit im selben Date halten, verlieren ihre Uhrzeit nicht.
 */
export function withDay(base: Date, year: number, month: number, day: number): Date {
  const next = new Date(base.getTime());
  next.setFullYear(year, month, day);
  return next;
}

/** Liegt der Kalendertag innerhalb der (optionalen) Grenzen? Grenzen zählen als ganzer Tag. */
export function isDayAllowed(d: Date, min?: Date, max?: Date): boolean {
  const day = startOfDay(d).getTime();
  if (min && day < startOfDay(min).getTime()) return false;
  if (max && day > startOfDay(max).getTime()) return false;
  return true;
}

/**
 * Welche Schnellwahl passt zum Feld? Ohne ausdrückliche Angabe aus den Grenzen abgeleitet:
 * - Obergrenze heute oder früher → Vergangenheit (Heute, Gestern, Vorgestern).
 * - Nur Untergrenze (z. B. «nächste Fälligkeit», «gültig bis») → Zukunft (Heute, Morgen).
 * - Sonst Vergangenheit: die meisten Einträge halten fest, was schon war.
 */
export function resolveQuickMode(quick: QuickMode | 'auto', now: Date, min?: Date, max?: Date): QuickMode {
  if (quick !== 'auto') return quick;
  if (max && startOfDay(max).getTime() <= startOfDay(now).getTime()) return 'past';
  if (min && !max) return 'future';
  return 'past';
}

export function quickDays(mode: QuickMode, now: Date, min?: Date, max?: Date): { key: QuickKey; day: Date }[] {
  const today = startOfDay(now);
  const list: { key: QuickKey; day: Date }[] =
    mode === 'past' ? [{ key: 'today', day: today }, { key: 'yesterday', day: addDays(today, -1) }, { key: 'dayBefore', day: addDays(today, -2) }]
    : mode === 'future' ? [{ key: 'today', day: today }, { key: 'tomorrow', day: addDays(today, 1) }]
    : [];
  return list.filter(q => isDayAllowed(q.day, min, max));
}

/** Wochen eines Monats, Montag zuerst. `null` = leere Zelle vor dem 1. bzw. nach dem letzten Tag. */
export function monthWeeks(year: number, month: number): (number | null)[][] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7; // Mo=0 … So=6
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const weeks: (number | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Hat der Monat mindestens einen erlaubten Tag? Steuert die Pfeile und die Monatsauswahl. */
export function monthAllowed(year: number, month: number, min?: Date, max?: Date): boolean {
  const first = new Date(year, month, 1);
  const last = new Date(year, month + 1, 0);
  if (min && last.getTime() < startOfDay(min).getTime()) return false;
  if (max && first.getTime() > startOfDay(max).getTime()) return false;
  return true;
}

export function yearAllowed(year: number, min?: Date, max?: Date): boolean {
  if (min && year < min.getFullYear()) return false;
  if (max && year > max.getFullYear()) return false;
  return true;
}

/** Monat, den der Kalender beim Öffnen zeigt: der gewählte Tag, sonst heute, innerhalb der Grenzen. */
export function initialMonth(value: Date | null, now: Date, min?: Date, max?: Date): { year: number; month: number } {
  let d = value ?? now;
  if (!value) {
    if (min && startOfDay(d) < startOfDay(min)) d = min;
    if (max && startOfDay(d) > startOfDay(max)) d = max;
  }
  return { year: d.getFullYear(), month: d.getMonth() };
}

/** Erstes Jahr der 12er-Seite in der Jahresauswahl, die `year` enthält. */
export function yearPageStart(year: number): number {
  return year - (((year % 12) + 12) % 12);
}
