// Terminumfrage erstellen (Mockup terminumfrage/mockup-terminumfrage.png) — reine Logik,
// kein React, kein Netz. Das gespeicherte Format bleibt wie bisher: Datum TT.MM.JJJJ in der
// Oberfläche (NeuerTermin), Uhrzeit HH:MM. Am Server ändert sich nichts.
import type { NeuerTermin } from '@/types/umfrage';

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Date → TT.MM.JJJJ (Format von NeuerTermin.datum). */
export const chDate = (d: Date) => `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}`;
export const fmtHM = (d: Date) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

/** TT.MM.JJJJ → lokales Date (Mitternacht), sonst null. */
export function parseCh(ch: string): Date | null {
  const m = ch.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (!m) return null;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return d.getMonth() === Number(m[2]) - 1 ? d : null;
}

/** "HH:MM" → Minuten seit Mitternacht, sonst null. */
export function minutesOf(hm: string): number | null {
  const m = hm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]); const min = Number(m[2]);
  return h > 23 || min > 59 ? null : h * 60 + min;
}

/** "HH:MM" → Date (nur Uhrzeit zählt) für das Zeitfeld. */
export function timeDate(hm: string): Date | null {
  const min = minutesOf(hm);
  return min === null ? null : new Date(2000, 0, 1, Math.floor(min / 60), min % 60);
}

/** Beginn + Dauer → Ende; bleibt am selben Tag (höchstens 23:59). */
export function addMinutes(hm: string, minutes: number): string {
  const start = minutesOf(hm);
  if (start === null) return '';
  const end = Math.min(start + minutes, 23 * 60 + 59);
  return `${pad2(Math.floor(end / 60))}:${pad2(end % 60)}`;
}

export const START_TIMES = ['08:00', '09:00', '10:00', '13:00', '14:00', '17:30', '18:30'] as const;
/** Dauer in Minuten; null = offenes Ende (bis = von, wie bisher bei leerem «Bis»). */
export const DURATIONS = [60, 90, 120, 180, null] as const;
export type Duration = (typeof DURATIONS)[number];

/** Dauer eines bestehenden Vorschlags, falls sie einer der Auswahlen entspricht. */
export function durationOf(von: string, bis: string): Duration {
  const a = minutesOf(von); const b = minutesOf(bis);
  if (a === null || b === null) return null;
  const d = b - a;
  return d === 60 || d === 90 || d === 120 || d === 180 ? d : null;
}

/** Die nächsten Tage ab heute für die Tagesleiste. */
export function dayStrip(now: number, count = 56): Date[] {
  const t = new Date(now);
  return Array.from({ length: count }, (_, i) => new Date(t.getFullYear(), t.getMonth(), t.getDate() + i));
}

const key = (tm: NeuerTermin) => {
  const d = parseCh(tm.datum);
  return `${d ? d.getTime() : 0}|${tm.von}`;
};

/** Nach Tag und Beginn sortiert. */
export function sortSlots(slots: readonly NeuerTermin[]): NeuerTermin[] {
  return [...slots].sort((a, b) => {
    const da = parseCh(a.datum)?.getTime() ?? 0; const db = parseCh(b.datum)?.getTime() ?? 0;
    return da - db || (minutesOf(a.von) ?? 0) - (minutesOf(b.von) ?? 0);
  });
}

/** Gleicher Tag und gleicher Beginn schon vorhanden? (index = der bearbeitete, zählt nicht) */
export function slotExists(slots: readonly NeuerTermin[], slot: NeuerTermin, index: number | null = null): boolean {
  return slots.some((s, i) => i !== index && key(s) === key(slot));
}

/** Vollständig: gültiger Tag und Beginn. */
export function slotComplete(tm: NeuerTermin): boolean {
  return !!parseCh(tm.datum) && minutesOf(tm.von) !== null;
}

/** Derselbe Vorschlag eine Woche später. */
export function nextWeek(tm: NeuerTermin): NeuerTermin | null {
  const d = parseCh(tm.datum);
  if (!d) return null;
  return { ...tm, datum: chDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7)) };
}

/** Zuletzt benutzte Orte dieser Umfrage (ohne Doppelte), für die Ort-Auswahl. */
export function knownPlaces(slots: readonly NeuerTermin[]): string[] {
  const out: string[] = [];
  for (const s of slots) { const o = s.ort.trim(); if (o && !out.includes(o)) out.push(o); }
  return out.slice(0, 4);
}

/** Frist: keine, x Tage vor dem ersten Vorschlag, oder eigenes Datum. */
export type DeadlineChoice = 'none' | 1 | 3 | 'custom';

/** Tag der Frist (lokal). Relative Frist liegt nie vor heute. */
export function deadlineDay(choice: DeadlineChoice, slots: readonly NeuerTermin[], custom: Date | null, now: number): Date | null {
  if (choice === 'none') return null;
  if (choice === 'custom') return custom;
  const first = sortSlots(slots.filter(slotComplete))[0];
  const d = first ? parseCh(first.datum) : null;
  if (!d) return null;
  const t = new Date(now);
  const today = new Date(t.getFullYear(), t.getMonth(), t.getDate());
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate() - choice);
  return day < today ? today : day;
}

export const SEAT_STEPS = [null, 5, 8, 10, 12, 15, 20] as const;

export type CreateHint = 'needTitle' | 'needDates' | 'needRecipients' | 'needName';
/** Was fehlt noch, in der Reihenfolge der Seite; null = bereit zum Senden. */
export function createHint(f: { titel: string; arten: readonly string[]; slots: readonly NeuerTermin[]; recipients: number; trainerName: string }): CreateHint | null {
  if (!f.titel.trim() && f.arten.length === 0) return 'needTitle';
  if (f.recipients === 0) return 'needRecipients';
  if (f.slots.length === 0 || !f.slots.every(slotComplete)) return 'needDates';
  if (!f.trainerName.trim()) return 'needName';
  return null;
}

/** Stand einer eigenen Umfrage für «Meine Umfragen». */
export type ListState = 'open' | 'overdue' | 'fixed' | 'closed';
export function listState(p: { status: 'offen' | 'abgeschlossen'; festgelegt: boolean; antwortBis: string | null }, now: number): ListState {
  if (p.festgelegt) return 'fixed';
  if (p.status !== 'offen') return 'closed';
  return p.antwortBis && new Date(p.antwortBis).getTime() < now ? 'overdue' : 'open';
}
