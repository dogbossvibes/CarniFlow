import { createCondition } from '@/services/healthService';
import { checkIssues, type CheckIssue, type DogCheck } from './model';

// Hundecheck → Gesundheitsakte. Nur auf ausdrücklichen Wunsch (Schalter im Hundecheck
// oder Knopf in der Auswertung). Legt einen NEUEN Eintrag an (dog_health_conditions,
// Art «diagnosis», Status «active»); bestehende Einträge werden nie verändert.

export interface HealthEntryText {
  /** Titel je Auffälligkeit, z. B. «Pfoten gerötet nach Canicross». */
  title: (issue: CheckIssue) => string;
  /** Notiz, z. B. «Canicross am 4.12.2026, 5,0 km.» */
  note: string;
}

/** Titel und Notiz des Eintrags (rein). Null, wenn nichts Auffälliges vorliegt. */
export function healthEntryFor(check: DogCheck, text: HealthEntryText): { name: string; note: string } | null {
  const issues = checkIssues(check);
  if (!issues.length) return null;
  const name = issues.map(text.title).join(' · ').slice(0, 120);
  const note = [text.note, check.note].filter(Boolean).join('\n').slice(0, 1000);
  return { name, note };
}

/** Eintrag anlegen. Liefert die neue id oder null (z. B. ohne Netz). */
export async function addCheckToHealthRecord(check: DogCheck, text: HealthEntryText, dayIso: string): Promise<string | null> {
  const entry = healthEntryFor(check, text);
  if (!entry) return null;
  try {
    const result = await createCondition(check.dogId, {
      kind: 'diagnosis', name: entry.name, status: 'active', started_on: dayIso, ended_on: null, note: entry.note,
    });
    return result.error || !result.data ? null : (result.data as { id?: string }).id ?? null;
  } catch { return null; }
}
