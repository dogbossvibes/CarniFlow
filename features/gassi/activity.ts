import { getBreed, resolveBreedId, suggestedAdultSizeClass } from '@/features/dogs/breeds';
import { clampGoal, defaultGoal, weekProgress, weekStartMs, type WalkGoal, type WalkLite } from './model';

// Aktivitätsringe je Hund (Variante A, Entscheid Nutzerin 13.12.2026): Spazieren,
// Training und Zughundesport als bis zu drei Ringe ineinander. Nur Rechnen, kein Speicher.
//
// Training und Zughund haben je ein eigenes Wochenziel im selben Datensatz wie das
// Gassi-Ziel (dog_walk_goals). Bedeutung des gespeicherten Werts:
//   undefined/null = automatisch: Ring erscheint mit Startwert, sobald der Hund in den
//                    letzten 8 Wochen diese Art gemacht hat
//   0              = aus: Ring nie zeigen
//   n > 0          = eigenes Ziel (Training: Einheiten, Zughund: km pro Woche)

export type Energy = 'calm' | 'medium' | 'active';
export const ENERGIES: readonly Energy[] = ['calm', 'medium', 'active'];

/**
 * Richtwerte Spazieren in Minuten pro Woche für gesunde erwachsene Hunde. Keine
 * offizielle Zahl: Das Recht (TierSchHuV § 2, TSchV Art. 71) verlangt nur täglichen,
 * an Rasse, Alter und Gesundheit angepassten Auslauf; PDSA nennt für viele Rassen
 * mindestens 1–2 Stunden am Tag, für Arbeitsrassen deutlich mehr.
 * `goal` ist der vorgeschlagene Startwert innerhalb der Spanne.
 */
export const ENERGY_RANGES: Record<Energy, { from: number | null; to: number | null; goal: number }> = {
  calm: { from: null, to: 420, goal: 420 },    // bis etwa 1 h am Tag
  medium: { from: 420, to: 840, goal: 630 },   // 1–2 h am Tag (PDSA: «mindestens 1–2 Stunden»)
  active: { from: 840, to: null, goal: 840 },  // ab 2 h am Tag (Arbeitsrassen «deutlich mehr»)
};

export function isEnergy(v: unknown): v is Energy {
  return typeof v === 'string' && (ENERGIES as readonly string[]).includes(v);
}

/** Vorgeschlagenes Spazier-Ziel für einen Bewegungstyp. Welpen und ältere Hunde weniger. */
export function energyGoal(energy: Energy, birthDate: string | null | undefined, nowMs: number): WalkGoal {
  const base = defaultGoal(birthDate, nowMs);
  if (base.target === 150) return base;   // Welpe: kurze Runden, Startwert bleibt klein
  const target = ENERGY_RANGES[energy].goal;
  const senior = base.target === 210;
  return clampGoal({ unit: 'min', target: senior ? target * 0.7 : target });
}

/** Hund mit den Angaben, die das Startziel braucht. */
export type GoalDog = { birth_date?: string | null; breed?: string | null; gender?: 'male' | 'female' | null };

/**
 * Startziel, solange kein eigenes Ziel gespeichert ist (Wunsch Nutzerin 14.12.): der Richtwert
 * des Bewegungstyps, der zur Rasse passt (Welpe und Senior wie bei energyGoal). Ohne erkannte
 * Rasse der Startwert nach Alter. Setzt bewusst keinen Bewegungstyp: der bleibt eine eigene Wahl.
 */
export function autoGoal(dog: GoalDog | null | undefined, nowMs: number): WalkGoal {
  const birth = dog?.birth_date ?? null;
  const energy = suggestedEnergy(dog?.breed ?? null, dog?.gender ?? null);
  return energy ? energyGoal(energy, birth, nowMs) : defaultGoal(birth, nowMs);
}

/**
 * Bewegungstyp antippen (rein). Regeln:
 * - Derselbe Typ nochmals: abwählen. Das Spazier-Ziel bleibt.
 * - Ziel in Minuten: Ziel auf den Richtwert setzen (`applied`), wie bisher.
 * - Ziel in Kilometern oder «Kein Ziel»: Das Ziel bleibt. Der Richtwert wird nur angeboten
 *   (`offer`, Minuten pro Woche) und erst mit «Übernehmen» gesetzt.
 * `touched` nennt, was damit bewusst gesetzt ist (nur das geht beim Speichern ins Konto).
 */
export function pickEnergyResult(goal: WalkGoal, energy: Energy, birthDate: string | null | undefined, nowMs: number):
  { goal: WalkGoal; touched: ('goal' | 'energy')[]; applied: number | null; offer: number | null } {
  if (goal.energy === energy) return { goal: clampGoal({ ...goal, energy: null }), touched: ['energy'], applied: null, offer: null };
  const target = energyGoal(energy, birthDate, nowMs).target;
  if (goal.unit === 'min') return { goal: clampGoal({ ...goal, energy, target }), touched: ['goal', 'energy'], applied: target, offer: null };
  return { goal: clampGoal({ ...goal, energy }), touched: ['energy'], applied: null, offer: target };
}

/**
 * Vorschlag Bewegungstyp aus der Rasse (FCI-Gruppe), nur zur Vorauswahl. Grundlage:
 * Pickup et al. 2017 (J Nutr Sci 6:e10, 12'314 Rassehunde, UK): Jagd- und Hütehunde am
 * häufigsten über 30 min je Runde, Zwerg-/Gesellschaftshunde am seltensten; kleine Hunde
 * seltener als grosse. Kleine Rassen (xs/s) eine Stufe tiefer. Unbekannt/Mischling → null.
 */
const ENERGY_BY_FCI_GROUP: Record<number, Energy> = {
  1: 'active',  // Hüte- und Treibhunde
  2: 'medium',  // Pinscher, Schnauzer, Molosser, Sennenhunde
  3: 'medium',  // Terrier
  4: 'medium',  // Dachshunde
  5: 'medium',  // Spitze und Hunde vom Urtyp
  6: 'active',  // Lauf- und Schweisshunde
  7: 'active',  // Vorstehhunde
  8: 'active',  // Apportier-, Stöber- und Wasserhunde
  9: 'calm',    // Gesellschafts- und Begleithunde
  10: 'medium', // Windhunde
};

export function suggestedEnergy(breedText: string | null | undefined, sex: 'male' | 'female' | null | undefined): Energy | null {
  const id = resolveBreedId(breedText);
  const group = getBreed(id)?.group;
  const base = group ? ENERGY_BY_FCI_GROUP[group] : undefined;
  if (!base) return null;
  const size = suggestedAdultSizeClass(id, sex);
  if (size === 'xs' || size === 's') return base === 'active' ? 'medium' : 'calm';
  return base;
}

export const TRAINING_LIMITS = { min: 1, max: 14, step: 1, start: 3 } as const;
export const PULL_LIMITS = { min: 1, max: 300, step: 1, start: 10 } as const;

/** Gespeicherten Zielwert lesen: null = automatisch, 0 = aus, sonst geklemmt. */
export function parseActivityTarget(v: unknown, limits: { min: number; max: number }): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < 0) return null;
  if (n === 0) return 0;
  return Math.min(limits.max, Math.max(limits.min, Math.round(n)));
}

/** Ein Ereignis für Training (eine Einheit) oder Zughund (ein Lauf). */
export interface ActivityItem { dogIds: readonly string[]; at: string | null; amount: number }

function inRange(at: string | null, from: number, to: number): boolean {
  if (!at) return false;
  // Reines Datum («2026-12-13») als Ortszeit lesen, nicht als UTC-Mitternacht.
  const t = /^\d{4}-\d{2}-\d{2}$/.test(at) ? new Date(`${at}T12:00:00`).getTime() : Date.parse(at);
  return Number.isFinite(t) && t >= from && t < to;
}

function weekBounds(nowMs: number): [number, number] {
  const start = weekStartMs(nowMs);
  return [start, weekStartMs(start + 7 * 86_400_000 + 3_600_000)];
}

/** Summe der Woche von nowMs (Mo–So) für einen Hund. */
export function sumInWeek(items: readonly ActivityItem[], dogId: string, nowMs: number): number {
  const [from, to] = weekBounds(nowMs);
  return items.reduce((s, i) => (i.dogIds.includes(dogId) && inRange(i.at, from, to) ? s + i.amount : s), 0);
}

/** Hat der Hund in den letzten `weeks` Wochen (inkl. dieser) diese Art gemacht? */
export function activeRecently(items: readonly ActivityItem[], dogId: string, nowMs: number, weeks = 8): boolean {
  const [, to] = weekBounds(nowMs);
  const from = weekStartMs(nowMs) - (weeks - 1) * 7 * 86_400_000;
  return items.some(i => i.dogIds.includes(dogId) && inRange(i.at, from, to));
}

export type RingKind = 'walk' | 'training' | 'pull';
export interface Ring { kind: RingKind; done: number; target: number; ratio: number; unit: 'min' | 'km' | 'count' | 'none' }

/** Wert eines Ziels auflösen: null → Startwert, falls kürzlich aktiv; 0 → kein Ring. */
function activityTarget(stored: number | null | undefined, recent: boolean, start: number): number {
  if (stored === 0) return 0;
  if (typeof stored === 'number' && stored > 0) return stored;
  return recent ? start : 0;
}

/**
 * Ringe eines Hundes von aussen nach innen: Spazieren immer (auch ohne Ziel, dann leer),
 * Training und Zughund nur mit Ziel bzw. wenn kürzlich gemacht.
 */
export function ringsForDog(
  dogId: string,
  goal: WalkGoal,
  walks: readonly WalkLite[],
  training: readonly ActivityItem[],
  pulls: readonly ActivityItem[],
  nowMs: number,
): Ring[] {
  const p = weekProgress(walks, dogId, goal, nowMs);
  const rings: Ring[] = [{ kind: 'walk', done: p.done, target: p.target, ratio: p.ratio, unit: goal.unit }];
  const tTarget = activityTarget(goal.training, activeRecently(training, dogId, nowMs), TRAINING_LIMITS.start);
  if (tTarget > 0) {
    const done = sumInWeek(training, dogId, nowMs);
    rings.push({ kind: 'training', done, target: tTarget, ratio: Math.min(1, done / tTarget), unit: 'count' });
  }
  const zTarget = activityTarget(goal.pullKm, activeRecently(pulls, dogId, nowMs), PULL_LIMITS.start);
  if (zTarget > 0) {
    const done = sumInWeek(pulls, dogId, nowMs);
    rings.push({ kind: 'pull', done, target: zTarget, ratio: Math.min(1, done / zTarget), unit: 'km' });
  }
  return rings;
}

/** Trainings-Zeitleiste → Einheiten je Hund (ohne Zughund-Läufe, die haben ihren Ring). */
export function trainingItemsFromFeed(feed: readonly { dog_id?: string | null; session_date?: string | null; sessionType?: string | null; walk?: { dogIds: readonly string[]; training: boolean } }[]): ActivityItem[] {
  const out: ActivityItem[] = [];
  for (const f of feed) {
    if (f.sessionType === 'zughund') continue;
    // Spaziergang nur mit «Als Training zählen», dann für alle Hunde dabei (17.12.).
    if (f.sessionType === 'gassi') {
      if (f.walk?.training && f.walk.dogIds.length) out.push({ dogIds: [...f.walk.dogIds], at: f.session_date ?? null, amount: 1 });
      continue;
    }
    if (!f.dog_id) continue;
    out.push({ dogIds: [f.dog_id], at: f.session_date ?? null, amount: 1 });
  }
  return out;
}

/** Zughund-Läufe → km je Hund. */
export function pullItemsFromRuns(runs: readonly { dogIds: readonly string[]; startedAt: string | null; distanceM: number }[]): ActivityItem[] {
  return runs.map(r => ({ dogIds: r.dogIds, at: r.startedAt, amount: Math.max(0, r.distanceM) / 1000 }));
}
