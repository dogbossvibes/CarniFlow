import type { BodyConditionScore } from '@/services/weightBodyService';
import { weightDay } from './weightJournal';

// Körperzustand (Body Condition Score) nach dem 9-Stufen-System der WSAVA.
// ANYVO bewertet nicht selbst: die Stufe kommt immer von der Besitzerin / dem Besitzer.

export type BodyConditionGroup = 'thin' | 'ideal' | 'heavy' | 'obese';
export const BODY_CONDITION_GROUPS: { key: BodyConditionGroup; from: number; to: number; pick: number }[] = [
  { key: 'thin', from: 1, to: 3, pick: 3 },
  { key: 'ideal', from: 4, to: 5, pick: 5 },
  { key: 'heavy', from: 6, to: 7, pick: 6 },
  { key: 'obese', from: 8, to: 9, pick: 8 },
];

export function bodyConditionGroup(score: number): BodyConditionGroup | null {
  return BODY_CONDITION_GROUPS.find(group => score >= group.from && score <= group.to)?.key ?? null;
}

/** Messungen chronologisch (Datum, dann Erfassungszeit); ungültige Daten bleiben erhalten, aber am Anfang. */
export function sortedScores(scores: BodyConditionScore[]): BodyConditionScore[] {
  return scores.slice().sort((a, b) => (weightDay(a.scored_on) ?? 0) - (weightDay(b.scored_on) ?? 0) || a.created_at.localeCompare(b.created_at));
}

export type ComfortStatus = { state: 'in' | 'above' | 'below'; difference: number };

/** Lage des aktuellen Gewichts zum selbst gesetzten Wohlfühlbereich (offene Grenze = keine Grenze). */
export function comfortStatus(weight: number | null, min: number | null, max: number | null): ComfortStatus | null {
  if (weight === null || !Number.isFinite(weight) || (min === null && max === null)) return null;
  if (max !== null && weight > max) return { state: 'above', difference: weight - max };
  if (min !== null && weight < min) return { state: 'below', difference: min - weight };
  return { state: 'in', difference: 0 };
}

/** Eingaben «von/bis» prüfen. Leere Felder = keine Grenze. */
export function parseComfortRange(minText: string, maxText: string): { min: number | null; max: number | null } | 'invalid' {
  const parse = (text: string) => {
    const trimmed = text.trim().replace(',', '.');
    if (!trimmed) return null;
    const value = Number(trimmed);
    return Number.isFinite(value) && value > 0 && value < 1000 ? Math.round(value * 100) / 100 : NaN;
  };
  const min = parse(minText), max = parse(maxText);
  if (Number.isNaN(min) || Number.isNaN(max)) return 'invalid';
  if (min !== null && max !== null && !(min < max)) return 'invalid';
  return { min, max };
}

const DAY = 86_400_000;

/**
 * Trainingsstunden pro Kalenderwoche (Montag bis Sonntag) zwischen erstem und letztem Tag der Kurve.
 * Wochen ohne Training zählen als 0, damit Lücken sichtbar sind.
 */
export function trainingWeeks(minutes: { date: string; minutes: number }[], firstDay: number, lastDay: number): { start: number; end: number; hours: number }[] {
  if (!Number.isFinite(firstDay) || !Number.isFinite(lastDay) || lastDay < firstDay) return [];
  const monday = (day: number) => { const weekday = (new Date(day).getUTCDay() + 6) % 7; return day - weekday * DAY; };
  const weeks: { start: number; end: number; hours: number }[] = [];
  for (let start = monday(firstDay); start <= lastDay && weeks.length < 160; start += 7 * DAY) weeks.push({ start, end: start + 6 * DAY, hours: 0 });
  for (const entry of minutes) {
    const day = weightDay(entry.date);
    if (day === null) continue;
    const week = weeks.find(item => day >= item.start && day <= item.end);
    if (week) week.hours += entry.minutes / 60;
  }
  return weeks;
}
