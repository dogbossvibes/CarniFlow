import AsyncStorage from '@react-native-async-storage/async-storage';
import { parseRoutePlan, ROUTE_LIMITS, RoutePlanError, validateRoutePlan, type RoutePlan } from './model';

// Geplante Strecken: nur auf diesem Gerät, je Konto getrennt (wie die Heimzone und die
// Gassi-Einstellungen). Kein Server, keine Migration. Schreiben läuft nacheinander, damit
// zwei schnelle Speichervorgänge sich nicht gegenseitig überschreiben.

const plansKey = (userId: string) => `anyvo.routePlans.v1.${userId}`;
const gassiPlanKey = (userId: string) => `anyvo.routePlans.gassiChoice.v1.${userId}`;
// Neu angelegte Strecken je Kalendermonat (Newbie-Kontingent, Entscheid 2026-12-15).
const createdKey = (userId: string) => `anyvo.routePlans.created.v1.${userId}`;

/** Kalendermonat in Ortszeit, z. B. '2026-12'. */
export function routeMonthKey(now: number): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

interface CreatedLog { month: string; ids: string[] }
async function readCreated(userId: string, now: number): Promise<CreatedLog> {
  const month = routeMonthKey(now);
  try {
    const raw = await AsyncStorage.getItem(createdKey(userId));
    const o = raw ? JSON.parse(raw) as Partial<CreatedLog> : null;
    if (o && o.month === month && Array.isArray(o.ids)) return { month, ids: o.ids.filter((x): x is string => typeof x === 'string').slice(0, 1000) };
  } catch { /* unlesbar: neu beginnen */ }
  return { month, ids: [] };
}

/** Wie viele neue Strecken in diesem Kalendermonat schon gespeichert wurden. */
export async function newRoutePlansThisMonth(userId: string | null, now = Date.now()): Promise<number> {
  if (!userId) return 0;
  return (await readCreated(userId, now)).ids.length;
}

let queue: Promise<unknown> = Promise.resolve();
function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn, fn);
  queue = next.catch(() => {});
  return next;
}

async function readAll(userId: string): Promise<RoutePlan[]> {
  const raw = await AsyncStorage.getItem(plansKey(userId));
  if (!raw) return [];
  let list: unknown;
  try { list = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(list)) return [];
  return list.map(parseRoutePlan).filter((p): p is RoutePlan => !!p);
}

/** Alle Strecken, zuletzt bearbeitete zuerst. Lesefehler liefern eine leere Liste. */
export async function listRoutePlans(userId: string | null): Promise<RoutePlan[]> {
  if (!userId) return [];
  try { return (await readAll(userId)).sort((a, b) => b.updatedAt - a.updatedAt); } catch { return []; }
}

export async function getRoutePlan(userId: string | null, id: string | null | undefined): Promise<RoutePlan | null> {
  if (!userId || !id) return null;
  return (await listRoutePlans(userId)).find(p => p.id === id) ?? null;
}

/**
 * Speichert eine neue oder geänderte Strecke. Wirft RoutePlanError ('NAME' | 'POINTS' |
 * 'SHORT' | 'LIMIT' | 'MONTH_LIMIT' | 'STORAGE'). monthlyNewLimit (nur Newbie) begrenzt
 * NEUE Strecken pro Kalendermonat; Bearbeiten bestehender Strecken ist immer erlaubt. Andere Strecken bleiben unverändert erhalten, auch
 * Einträge, die diese Version nicht lesen kann; ein unlesbarer Speicher wird nie
 * überschrieben (STORAGE).
 */
export function saveRoutePlan(
  userId: string, plan: RoutePlan, now = Date.now(),
  opts: { monthlyNewLimit?: number } = {},
): Promise<RoutePlan> {
  const valid = { ...validateRoutePlan(plan), updatedAt: now };
  return serialize(async () => {
    let raw: string | null;
    try { raw = await AsyncStorage.getItem(plansKey(userId)); } catch { throw new RoutePlanError('STORAGE'); }
    // Auf der Rohliste arbeiten: Einträge, die diese Version nicht lesen kann (z. B. ein
    // späteres Format), bleiben unverändert im Speicher und gehen beim Speichern nicht verloren.
    let rawList: unknown[] = [];
    if (raw) {
      let parsed: unknown;
      try { parsed = JSON.parse(raw); } catch { throw new RoutePlanError('STORAGE'); }
      if (!Array.isArray(parsed)) throw new RoutePlanError('STORAGE');
      rawList = parsed;
    }
    const hasId = (p: unknown) => !!p && typeof p === 'object' && (p as { id?: unknown }).id === valid.id;
    const exists = rawList.some(hasId);
    const readable = rawList.filter(p => !!parseRoutePlan(p)).length;
    if (!exists && readable >= ROUTE_LIMITS.plans) throw new RoutePlanError('LIMIT');
    const created = exists ? null : await readCreated(userId, now);
    if (created && opts.monthlyNewLimit != null && created.ids.length >= opts.monthlyNewLimit) throw new RoutePlanError('MONTH_LIMIT');
    const next = exists ? rawList.map(p => (hasId(p) ? valid : p)) : [...rawList, valid];
    try { await AsyncStorage.setItem(plansKey(userId), JSON.stringify(next)); } catch { throw new RoutePlanError('STORAGE'); }
    // Zählen erst nach dem Speichern (ein Fehler kostet nichts). Fehler beim Zählen ändern
    // die gespeicherte Strecke nicht.
    if (created) {
      try { await AsyncStorage.setItem(createdKey(userId), JSON.stringify({ month: created.month, ids: [...created.ids, valid.id] })); } catch { /* nur Zähler */ }
    }
    return valid;
  });
}

/** Löscht nur diese eine Strecke (auf ausdrücklichen Wunsch). Gespeicherte Läufe bleiben unberührt. */
export function removeRoutePlan(userId: string, id: string): Promise<void> {
  return serialize(async () => {
    const raw = await AsyncStorage.getItem(plansKey(userId));
    if (!raw) return;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new RoutePlanError('STORAGE');
    const next = parsed.filter(p => !(p && typeof p === 'object' && (p as { id?: unknown }).id === id));
    await AsyncStorage.setItem(plansKey(userId), JSON.stringify(next));
  });
}

/** Zuletzt im Gassi-Modus gewählte Strecke (null = ohne Strecke). */
export async function getGassiPlanChoice(userId: string | null): Promise<string | null> {
  if (!userId) return null;
  try { const v = await AsyncStorage.getItem(gassiPlanKey(userId)); return v && /^[a-zA-Z0-9-]{1,64}$/.test(v) ? v : null; } catch { return null; }
}

export async function setGassiPlanChoice(userId: string, id: string | null): Promise<void> {
  try {
    if (id) await AsyncStorage.setItem(gassiPlanKey(userId), id);
    else await AsyncStorage.removeItem(gassiPlanKey(userId));
  } catch { /* nur Komfort */ }
}

// Auswahl aus «Alle Strecken» bzw. nach «Neue zeichnen»/«Bearbeiten» an den Start-Bildschirm
// zurückgeben (nur im Speicher, gilt für den nächsten Fokus). `saved` = die Strecke wurde
// dabei gespeichert (Start-Bildschirm zeigt dann kurz «Strecke gespeichert»).
let picked: { ctx: string; id: string; saved: boolean } | null = null;
export function setPickedRoutePlan(ctx: string, id: string, saved = false): void { picked = { ctx, id, saved }; }
export function takePickedRoutePlanInfo(ctx: string): { id: string; saved: boolean } | null {
  if (!picked || picked.ctx !== ctx) return null;
  const { id, saved } = picked;
  picked = null;
  return { id, saved };
}
export function takePickedRoutePlan(ctx: string): string | null {
  return takePickedRoutePlanInfo(ctx)?.id ?? null;
}
