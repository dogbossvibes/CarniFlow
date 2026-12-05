/**
 * Vereins-Abo (Spec 6, Teil B2): Store-Belege der Abo-Gruppe «Verein» → Eingabe für
 * public.club_plan_store_apply_v1. Rein und testbar; liest nichts selbst.
 *
 * Grundsätze: Stufe und Plätze nur aus der Server-Tabelle (club-products.ts), nie aus der App.
 * Zeiten aus V2 (authentifiziert), Erstattung und Kulanzfrist zusätzlich aus V1 desselben
 * Produkts und Stores. Die Gruppe kommt nur aus dem RevenueCat-Attribut `club_group_id`;
 * ob sie der Käufer:in gehört, prüft die Datenbank.
 */
import { clubProductOf } from './club-products.ts';

export const CLUB_GROUP_ATTRIBUTE = 'club_group_id';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Ein Vereinsbeleg, wie ihn provider.observe aus V2 liest. */
export type ClubObservation = {
  key: string; id: string; owner: string; store: string; environment: 'production' | 'sandbox';
  product: string; periodStart: number; periodEnd: number; endsAt: number;
  status: string; renewal: string; givesAccess: boolean;
};

/** Eingabe je Beleg für club_plan_store_apply_v1 (keine Personendaten). */
export type ClubApplyReceipt = {
  storeKey: string; productId: string; tier: 'club' | 'club_plus'; seatLimit: number;
  environment: 'production' | 'sandbox'; givesAccess: boolean; activeUntilMs: number;
  periodEndMs: number; cancelAtPeriodEnd: boolean; refundedAtMs: number | null;
};

export type ClubApplyInput = { owner: string; attribute: string | null; receipts: ClubApplyReceipt[] };

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
const time = (v: unknown): number | null => {
  if (typeof v !== 'string') return null;
  const n = Date.parse(v);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
};

/** Attribut `club_group_id` aus dem V1-Kundenstand; nur eine UUID, sonst null. */
export function clubGroupAttribute(v1Subscriber: unknown): string | null {
  const value = obj(obj(obj(v1Subscriber).subscriber_attributes)[CLUB_GROUP_ATTRIBUTE]).value;
  return typeof value === 'string' && uuid.test(value.toLowerCase()) ? value.toLowerCase() : null;
}

/** V1-Eintrag desselben Produkts und Stores, nur wenn eindeutig. */
function v1Match(v1Subscriptions: unknown, o: ClubObservation): Record<string, unknown> | null {
  const hits = Object.entries(obj(v1Subscriptions))
    .filter(([product, v]) => product === o.product && obj(v).store === o.store
      && (o.environment === 'sandbox' ? obj(v).is_sandbox === true : obj(v).is_sandbox === false));
  return hits.length === 1 ? obj(hits[0][1]) : null;
}

export function clubApplyReceipt(o: ClubObservation, v1Subscriptions: unknown, now: number): ClubApplyReceipt | null {
  const product = clubProductOf(o.product);
  if (!product) return null;
  const v1 = v1Match(v1Subscriptions, o);
  const base = o.renewal === 'has_already_renewed' ? o.endsAt : o.periodEnd;
  let until = base;
  if (o.givesAccess && o.status === 'in_grace_period') {
    const grace = time(v1?.grace_period_expires_date);
    if (grace !== null && grace > until) until = grace;
  }
  if (!o.givesAccess) until = Math.min(base, now);
  const refunded = time(v1?.refunded_at);
  const refundedAtMs = refunded !== null && refunded >= o.periodStart && refunded <= now ? refunded : null;
  return {
    storeKey: o.key, productId: o.product, tier: product.tier, seatLimit: product.seatLimit,
    environment: o.environment, givesAccess: o.givesAccess, activeUntilMs: until,
    periodEndMs: base, cancelAtPeriodEnd: o.renewal === 'will_not_renew', refundedAtMs,
  };
}

/** Alle Vereinsbelege einer Person → eine Eingabe für die Datenbank (oder null, wenn keine). */
export function clubApplyInput(owner: string, observations: ClubObservation[], v1Subscriber: unknown, now: number): ClubApplyInput | null {
  const mine = observations.filter(o => o.owner === owner);
  if (!mine.length) return null;
  const subs = obj(v1Subscriber).subscriptions;
  const receipts = mine.map(o => clubApplyReceipt(o, subs, now)).filter((r): r is ClubApplyReceipt => r !== null);
  return receipts.length ? { owner, attribute: clubGroupAttribute(v1Subscriber), receipts } : null;
}

/** Sandbox-Käufe gelten nur für ausdrücklich freigegebene Testkonten (Secret CLUB_SANDBOX_OWNERS). */
export function clubSandboxOwners(raw: string | undefined): Set<string> {
  return new Set((raw ?? '').split(',').map(s => s.trim().toLowerCase()).filter(s => uuid.test(s)));
}
