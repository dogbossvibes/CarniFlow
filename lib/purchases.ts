import { Platform } from 'react-native';
import { createPurchaseAccountAdapter } from './purchaseAccountAdapter';
import { trackUsage } from '@/lib/usageStats';
import { PRODUCT_IDS, type SubscriptionPlan } from '@/features/subscription/plans';
import type { StoreTrialOffer } from '@/features/subscription/activeTrial';
import { CLUB_ENTITLEMENT, CLUB_OFFERING, clubProductInfo, clubRank, isClubStoreProduct, type ClubPeriod, type ClubTier } from '@/features/subscription/clubProducts';

// RevenueCat (Apple/Google In-App-Purchase). Nativ → defensiv laden, damit Expo
// Go / ein Build ohne das Modul nicht crasht. Ohne API-Key bleibt IAP inaktiv
// und die App zeigt den Trial-Fallback.
let Purchases: any = null;
// eslint-disable-next-line @typescript-eslint/no-require-imports
try { Purchases = require('react-native-purchases').default; } catch { Purchases = null; }
export const PURCHASES_AVAILABLE = Purchases != null;

const IOS_KEY     = process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY ?? '';
const ANDROID_KEY = process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY ?? '';

// Zwei Stufen: Pro und Trainer. Das Trainer-Abo enthält die Pro-Funktionen —
// Entitlement-Namen müssen im RevenueCat-Dashboard so heissen.
// Produkte: anyvo_active_monthly_10 (CHF 10) / anyvo_founder_active_monthly_8.00
// (CHF 8) / anyvo_trainer_monthly_30.00 (CHF 30). IDs siehe features/subscription/plans.ts.
export const ENTITLEMENTS = { pro: 'pro', trainer: 'trainer' } as const;
export type Tier = 'pro' | 'trainer';
export type RestorablePlan = Exclude<SubscriptionPlan, 'newbie'>;

let accountAdapter: ReturnType<typeof createPurchaseAccountAdapter> | null = null;
function purchasesApiKey(): string {
  return Platform.OS === 'ios' ? IOS_KEY : ANDROID_KEY;
}
function purchaseAccount() {
  if (!accountAdapter) {
    // Lazy binding keeps pure product/price helpers usable without starting auth.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { supabase } = require('@/lib/supabase') as typeof import('@/lib/supabase');
    accountAdapter = createPurchaseAccountAdapter(supabase.auth, Purchases, purchasesApiKey);
  }
  return accountAdapter;
}

// Auth observations invalidate stale callers synchronously; identity changes and
// native operations themselves use the same queue. Never configure anonymously.
export function configurePurchases(userId?: string) {
  void ensurePurchasesConfigured(userId);
}
export async function ensurePurchasesConfigured(userId?: string): Promise<boolean> {
  if (!Purchases || !purchasesApiKey()) return false;
  try { return await purchaseAccount().ensure(userId); } catch { return false; }
}
export function purchasesReady(): boolean {
  return PURCHASES_AVAILABLE && !!accountAdapter?.isReady();
}
export function isPurchaseAccountCurrent(userId: string): boolean {
  return !!accountAdapter?.isCurrent(userId);
}

export interface PurchasePackage {
  id:          string;
  offeringId:  string;
  title:       string;
  priceString: string;       // lokalisierter Store-Preis
  packageType: string;
  productId:   string;
  tier:        Tier;         // aus Produkt-ID abgeleitet
  raw:         unknown;
}

export interface EntitlementResult {
  ok:         boolean;
  tier:       Tier | null;   // höchste aktive Stufe
  plan:       RestorablePlan | null;
  expiration: string | null;
  error?:     string;
  /** Grund eines fehlgeschlagenen Kaufs für verständliche Meldungen (nie den Store-Text zeigen). */
  reason?:    PurchaseFailure;
  cancelled?: boolean;
}

export type PurchaseFailure = 'pending' | 'offline' | 'owned' | 'other';

/** RevenueCat-Fehlercode → Grund (PURCHASES_ERROR_CODE). Rein, getestet. */
export function purchaseFailureReason(code: unknown): PurchaseFailure {
  switch (String(code ?? '')) {
    case '20': return 'pending';            // PAYMENT_PENDING_ERROR (z. B. Freigabe durch Eltern)
    case '10': case '35': return 'offline'; // NETWORK_ERROR, OFFLINE_CONNECTION_ERROR
    case '6':  return 'owned';              // PRODUCT_ALREADY_PURCHASED_ERROR
    default:   return 'other';
  }
}

export function hasStorePackageForProduct(packages: PurchasePackage[], productId: string | null | undefined): boolean {
  return !!productId && packages.some(p => canonicalStoreProduct(p.productId) === canonicalStoreProduct(productId));
}

// Exact base plans observed in the same ANYVO catalog; never strip arbitrary SKUs.
const STORE_PRODUCT_ALIASES: Record<string, string> = {
  'anyvo_active_monthly_10:anyvo-active-monthly-400': 'anyvo_active_monthly_10',
  // Active-Jahresabo (08.12.2026): Google-Basisplan `yearly` im bestehenden Active-Abo.
  'anyvo_active_monthly_10:yearly': 'anyvo_active_yearly',
  'anyvo_trainer_monthly_30.00:anyvo-trainer-monthly-3000': 'anyvo_trainer_monthly_30.00',
};
export function canonicalStoreProduct(identifier: string): string { return STORE_PRODUCT_ALIASES[identifier] ?? identifier; }

const TRAINER_IDS = new Set(['trainer', 'anyvo_trainer_monthly_30.00']);
const FOUNDER_IDS = new Set(['founder', 'founder_active', 'anyvo_founder_active_monthly_8.00']);
const ACTIVE_IDS = new Set(['pro', 'active', 'anyvo_active_monthly_10', 'anyvo_active_yearly']);
const NEWBIE_IDS = new Set(['newbie', 'anyvo_newbie_monthly_0']);

function rankIdentifier(id: string | null | undefined): RestorablePlan | null {
  if (!id) return null;
  id = canonicalStoreProduct(id);
  if (NEWBIE_IDS.has(id)) return null;
  if (TRAINER_IDS.has(id)) return 'trainer';
  if (FOUNDER_IDS.has(id)) return 'founder_active';
  if (ACTIVE_IDS.has(id)) return 'active';
  return null;
}

function betterPlan(a: RestorablePlan | null, b: RestorablePlan | null): RestorablePlan | null {
  const rank = (p: RestorablePlan | null) => p === 'trainer' ? 3 : p === 'founder_active' ? 2 : p === 'active' ? 1 : 0;
  return rank(b) > rank(a) ? b : a;
}

function expirationForPlan(info: any, plan: RestorablePlan | null): string | null {
  if (!plan) return null;
  const active = info?.entitlements?.active ?? {};
  for (const [identifier, entitlement] of Object.entries(active)) {
    if (rankIdentifier(identifier) === plan) return (entitlement as any)?.expirationDate ?? null;
  }
  return null;
}

export function planFromCustomerInfo(info: any): RestorablePlan | null {
  const active = info?.entitlements?.active ?? {};

  let entitlementPlan: RestorablePlan | null = null;
  for (const identifier of Object.keys(active)) {
    entitlementPlan = betterPlan(entitlementPlan, rankIdentifier(identifier));
  }
  if (entitlementPlan) return entitlementPlan;

  let activeSubscriptionPlan: RestorablePlan | null = null;
  for (const identifier of info?.activeSubscriptions ?? []) {
    activeSubscriptionPlan = betterPlan(activeSubscriptionPlan, rankIdentifier(identifier));
  }
  if (activeSubscriptionPlan) return activeSubscriptionPlan;

  // Historical identifiers include expired/refunded purchases. Only current
  // entitlements/subscriptions can select a paid restore; the server verifies it.
  return null;
}

export function restorePlanFromResult(result: EntitlementResult, currentPlan: SubscriptionPlan | null): RestorablePlan | null {
  if (result.plan) return result.plan;
  if (result.tier === 'trainer') return 'trainer';
  if (result.tier === 'pro') return currentPlan === 'founder_active' ? 'founder_active' : 'active';
  return null;
}

export function fromCustomerInfo(info: any): EntitlementResult {
  const plan = planFromCustomerInfo(info);
  const tier: Tier | null = plan === 'trainer' ? 'trainer' : plan ? 'pro' : null;
  return { ok: true, tier, plan, expiration: expirationForPlan(info, plan) };
}

function fromInfo(info: any): EntitlementResult {
  return fromCustomerInfo(info);
}

function tierOf(productId: string): Tier {
  return /trainer/i.test(productId) ? 'trainer' : 'pro';
}

export async function getPackages(): Promise<PurchasePackage[]> {
  if (!Purchases || !purchasesApiKey()) return [];
  try {
    const offerings = await purchaseAccount().readCurrent(() => Purchases.getOfferings()) as any;
    const offeringId = offerings.current?.identifier ?? '';
    const pkgs = offerings.current?.availablePackages ?? [];
    return pkgs.map((p: any) => {
      const productId = canonicalStoreProduct(p.product?.identifier ?? p.identifier);
      return {
        id:          p.identifier,
        offeringId,
        title:       p.product?.title ?? p.identifier,
        priceString: p.product?.priceString ?? '',
        packageType: p.packageType ?? '',
        productId,
        tier:        tierOf(productId),
        raw:         p,
      };
    });
  } catch (e: any) {
    // Defensiv: [] zurückgeben, damit die App nie am Offering-Fehler crasht.
    if (__DEV__) {
      console.warn('[RevenueCat] getOfferings failed', {
        platform: Platform.OS,
        code: e?.code ?? null,
        message: e?.message ?? null,
      });
    }
    return [];
  }
}

// Google-Play-Wechselmodus für Upgrades: Wechsel wirkt sofort, die verbleibende
// Zeit wird anteilig gutgeschrieben (RC-Standard für Upgrades). Der Wert ist der
// String-Enum-Wert von STORE_REPLACEMENT_MODE (react-native-purchases 10.x) und
// wird 1:1 an die native SDK übergeben. Nur für Android relevant.
export const ANDROID_UPGRADE_REPLACEMENT_MODE = 'WITH_TIME_PRORATION' as const;

export interface AndroidProductChange {
  oldProductIdentifier: string;
  replacementMode: typeof ANDROID_UPGRADE_REPLACEMENT_MODE;
}

// Baut die Android-Product-Change-Info für einen Abo-Wechsel. NUR auf Android und
// NUR wenn ein alter Produkt-Identifier vorliegt → sonst null (Neukauf oder iOS,
// wo StoreKit den Wechsel über die Subscription-Group regelt). Rein, testbar.
export function buildAndroidChangeInfo(
  platform: string,
  oldProductIdentifier: string | null | undefined,
): AndroidProductChange | null {
  if (platform !== 'android' || !oldProductIdentifier) return null;
  return { oldProductIdentifier, replacementMode: ANDROID_UPGRADE_REPLACEMENT_MODE };
}

// Persönliches Store-Abo aus activeSubscriptions. Vereinsprodukte (Spec 6) sind nie
// das «alte Produkt» eines persönlichen Wechsels: sonst würde Google Play beim Wechsel
// Newbie → Active das Vereins-Abo ersetzen. Rein, testbar.
export function personalStoreProductId(activeSubscriptions: unknown): string | null {
  const subs = (Array.isArray(activeSubscriptions) ? activeSubscriptions : [])
    .filter((id): id is string => typeof id === 'string' && !isClubStoreProduct(id));
  return subs.find(id => rankIdentifier(id) !== null) ?? subs[0] ?? null;
}

// Gibt es neben dem Vereins-Abo noch ein unbekanntes persönliches Store-Abo? Nur dann
// ist der Stand «unklar». Ein reines Vereins-Abo heisst: kein persönliches Abo.
export function hasUnknownPersonalStoreAccess(info: any): boolean {
  const subs: unknown[] = info?.activeSubscriptions ?? [];
  const ents = Object.entries(info?.entitlements?.active ?? {});
  return subs.some(id => typeof id === 'string' && !isClubStoreProduct(id))
    || ents.some(([name, e]) => name !== CLUB_ENTITLEMENT && !isClubStoreProduct((e as any)?.productIdentifier));
}

// Aktuell aktives Store-Abo-Produkt (für Android-Product-Change als
// oldProductIdentifier). Quelle: CustomerInfo.activeSubscriptions; bevorzugt ein
// bekanntes ANYVO-Produkt, sonst das erste aktive Abo. Wirft nie; null wenn IAP
// nicht bereit ist oder kein aktives Abo besteht.
export async function getActiveStoreProductId(userId: string): Promise<string | null> {
  if (!Purchases || !purchasesApiKey()) return null;
  try {
    const info = await purchaseAccount().run(userId, () => Purchases.getCustomerInfo()) as any;
    return personalStoreProductId(info?.activeSubscriptions);
  } catch {
    return null;
  }
}

export async function buyPackage(
  pkg: PurchasePackage,
  opts: { userId: string; oldProductIdentifier?: string | null },
): Promise<EntitlementResult> {
  if (!Purchases) return { ok: false, tier: null, plan: null, expiration: null, error: 'IAP nicht verfügbar' };
  try {
    // Android-Wechsel eines bestehenden Abos: alten Produkt-Identifier + Upgrade-
    // Modus übergeben → echter Subscription-Wechsel statt zweitem parallelem Abo.
    // iOS/Neukauf: change === null → unveränderter Standard-Kaufaufruf.
    const change = buildAndroidChangeInfo(Platform.OS, opts?.oldProductIdentifier);
    const { customerInfo } = await purchaseAccount().run(opts?.userId, () => change
      ? Purchases.purchasePackage(pkg.raw, null, change)
      : Purchases.purchasePackage(pkg.raw)) as { customerInfo: unknown };
    return fromInfo(customerInfo);
  } catch (e: any) {
    if (e?.userCancelled) {
      void trackUsage('purchase_cancelled', 'active');
      return { ok: false, tier: null, plan: null, expiration: null, cancelled: true };
    }
    if (__DEV__) {
      console.warn('[RevenueCat] purchase failed', {
        platform: Platform.OS,
        packageIdentifier: pkg.id,
        offeringId: pkg.offeringId,
        storeProductIdentifier: pkg.productId,
        code: e?.code ?? null,
        message: e?.message ?? null,
      });
    }
    return { ok: false, tier: null, plan: null, expiration: null, error: e?.message ?? 'Kauf fehlgeschlagen', reason: purchaseFailureReason(e?.code) };
  }
}

export async function restorePurchases(userId: string): Promise<EntitlementResult> {
  if (!Purchases) return { ok: false, tier: null, plan: null, expiration: null, error: 'IAP nicht verfügbar' };
  try {
    return fromInfo(await purchaseAccount().run(userId, () => Purchases.restorePurchases()));
  } catch (e: any) {
    return { ok: false, tier: null, plan: null, expiration: null, error: e?.message ?? 'Wiederherstellen fehlgeschlagen', reason: purchaseFailureReason(e?.code) };
  }
}

/** Apple-Angebotscode einlösen (Partner-Aktion, 17.12.2026). Codes stehen nie im Programmcode.
 * Öffnet nur Apples eigenes Einlöse-Fenster; freigeschaltet wird wie bei jedem
 * Kauf über Store → RevenueCat → Server, nie hier. Nur iOS: Google-Codes werden
 * im Google-Kauffenster eingelöst. Läuft im Konto der angemeldeten Person. */
export async function presentOfferCodeRedemption(userId: string): Promise<boolean> {
  if (!Purchases || Platform.OS !== 'ios' || typeof Purchases.presentCodeRedemptionSheet !== 'function') return false;
  try {
    await purchaseAccount().run(userId, () => Purchases.presentCodeRedemptionSheet());
    return true;
  } catch {
    return false;
  }
}

/** Meldet, wenn der Store einen neuen Abo-Stand liefert (nur als Anstoss zum Nachfragen,
 * der gemeldete Inhalt wird nicht verwendet). Gibt die Abmeldung zurück. */
export function onStoreSubscriptionUpdate(listener: () => void): () => void {
  if (!Purchases || !purchasesApiKey() || typeof Purchases.addCustomerInfoUpdateListener !== 'function') return () => {};
  const handler = () => listener();
  try { Purchases.addCustomerInfoUpdateListener(handler); } catch { return () => {}; }
  return () => { try { Purchases.removeCustomerInfoUpdateListener?.(handler); } catch { /* bereits abgemeldet */ } };
}

/** Fresh Store state is used only to present purchase actions, never to grant
 * capabilities. The adapter rejects results from a previous account/session. */
export async function getCurrentStoreSubscription(userId: string): Promise<EntitlementResult> {
  if (!Purchases || !purchasesApiKey()) return { ok: false, tier: null, plan: null, expiration: null };
  try {
    const info = await purchaseAccount().run(userId, async () => {
      await Purchases.invalidateCustomerInfoCache?.();
      return Purchases.getCustomerInfo();
    });
    const result = fromInfo(info);
    if (!result.plan && hasUnknownPersonalStoreAccess(info)) {
      return { ok: false, tier: null, plan: null, expiration: null };
    }
    return result;
  } catch {
    return { ok: false, tier: null, plan: null, expiration: null };
  }
}

// ── ACTIVE 3-Tage-Store-Trial (Introductory Offer) ───────────────────────────
// RevenueCat/Store ist die Quelle der Wahrheit für Verfügbarkeit, Preis UND die
// tatsächliche Trial-Dauer. Kein lokaler Timer, keine harte Preis-/Dauer-Codierung.

// ISO-8601-Periode (z. B. 'P4D', 'P1W', 'P1M') → Tage. Rein/testbar.
export function iso8601PeriodToDays(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const m = /^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?$/.exec(iso.trim());
  if (!m) return null;
  const [y, mo, w, d] = [m[1], m[2], m[3], m[4]].map(x => (x ? Number(x) : 0));
  const days = y * 365 + mo * 30 + w * 7 + d;
  return days > 0 ? days : null;
}

// RevenueCat periodUnit ('DAY'|'WEEK'|'MONTH'|'YEAR') × count → Tage.
export function unitCountToDays(unit: string | null | undefined, count: number | null | undefined): number | null {
  if (!unit || !count) return null;
  const u = String(unit).toUpperCase();
  const per = u.startsWith('DAY') ? 1 : u.startsWith('WEEK') ? 7 : u.startsWith('MONTH') ? 30 : u.startsWith('YEAR') ? 365 : 0;
  return per ? per * count : null;
}

// Grobes Abrechnungs-Intervall für die UI-Darstellung („… / Monat").
export function coarsePeriodLabel(iso: string | null | undefined): 'day' | 'week' | 'month' | 'year' | null {
  const days = iso8601PeriodToDays(iso);
  if (days == null) return null;
  if (days >= 360) return 'year';
  if (days >= 28) return 'month';
  if (days >= 7) return 'week';
  return 'day';
}

// Freie Trial-Dauer (Tage) aus einem RevenueCat-Produkt lesen — iOS introPrice
// (price 0) ODER Android freePhase (billingPeriod). null = kein Free-Trial konfiguriert.
export function freeTrialDaysFromProduct(product: any): number | null {
  const intro = product?.introPrice;
  if (intro && (intro.price === 0 || intro.price === '0' || intro.price === 0.0)) {
    return unitCountToDays(intro.periodUnit, intro.periodNumberOfUnits)
      ?? iso8601PeriodToDays(intro.period ?? intro.periodISO8601);
  }
  // Gekauft wird immer die defaultOption. Eine Gratisphase in einer anderen Option
  // (z. B. Partner-Angebot) darf deshalb nicht versprochen werden.
  const options: any[] = product?.defaultOption ? [product.defaultOption] : product?.subscriptionOptions ?? [];
  const freePhase = options.map(o => o?.freePhase).find(Boolean);
  const iso = freePhase?.billingPeriod?.iso8601 ?? freePhase?.billingPeriod;
  return iso8601PeriodToDays(typeof iso === 'string' ? iso : null);
}

/** Gratis-Tage, die diese Person beim Kauf dieses Pakets wirklich bekommt; null = keine. Wirft nie.
 * iOS: nur wenn Apple die Berechtigung klar bestätigt, sonst lieber nichts versprechen
 * (wer berechtigt ist, bekommt die Probezeit im Apple-Kauffenster trotzdem). */
export async function trialDaysForPackage(pkg: PurchasePackage): Promise<number | null> {
  const days = freeTrialDaysFromProduct((pkg.raw as any)?.product);
  if (days == null) return null;
  if (Platform.OS === 'ios') {
    try {
      const map = await Purchases.checkTrialOrIntroductoryPriceEligibility([pkg.productId]);
      // INTRO_ELIGIBILITY_STATUS: 0 unbekannt, 1 nicht berechtigt (schon genutzt), 2 berechtigt, 3 kein Angebot.
      if (map?.[pkg.productId]?.status !== 2) return null;
    } catch { return null; }
  }
  return days;
}

// Store-Trial-Angebot für ACTIVE. available=true nur, wenn ein Free-Trial-Phase
// im Store konfiguriert ist UND (iOS) die Introductory-Eligibility nicht klar
// „ineligible" meldet. So gibt es KEIN falsches Trial-Versprechen, wenn der Store
// (noch) nichts konfiguriert hat. Wirft nie.
export async function getActiveTrialOffer(): Promise<StoreTrialOffer> {
  const empty: StoreTrialOffer = { available: false, productId: null, priceString: null, period: null, freeTrialDays: null };
  if (!await ensurePurchasesConfigured()) return empty;
  try {
    const pkgs = await getPackages();
    const pkg = pkgs.find(p => p.productId === PRODUCT_IDS.activeMonthly) ?? pkgs.find(p => p.tier === 'pro');
    if (!pkg) return empty;
    const product = (pkg.raw as any)?.product;
    const freeTrialDays = await trialDaysForPackage(pkg);

    const periodIso = product?.subscriptionPeriod ?? product?.defaultOption?.pricingPhases?.slice(-1)?.[0]?.billingPeriod?.iso8601 ?? null;
    return {
      available:     freeTrialDays != null,
      productId:     pkg.productId,
      priceString:   pkg.priceString || null,
      period:        coarsePeriodLabel(periodIso) ?? 'month',
      freeTrialDays,
    };
  } catch {
    return empty;
  }
}

// ACTIVE-Trial kaufen (Store wickelt den 3-Tage-Free-Trial als Introductory Offer
// ab). Reiner Reuse des bestehenden Kauf-Flows — kein Sonderpfad.
export async function buyActiveTrial(userId: string): Promise<EntitlementResult> {
  if (!await ensurePurchasesConfigured(userId)) return { ok: false, tier: null, plan: null, expiration: null, error: 'IAP nicht verfügbar' };
  const pkgs = await getPackages();
  const pkg = pkgs.find(p => p.productId === PRODUCT_IDS.activeMonthly) ?? pkgs.find(p => p.tier === 'pro');
  if (!pkg) return { ok: false, tier: null, plan: null, expiration: null, error: 'ACTIVE-Paket nicht verfügbar' };
  return buyPackage(pkg, { userId });
}

// Store-Abo-Verwaltung: RevenueCat liefert die korrekte, plattformspezifische
// Management-URL (App Store bzw. Google Play) für das aktuelle Konto. null, wenn
// IAP nicht bereit ist, kein aktives Abo besteht oder der Store sie nicht liefert
// → der Aufrufer nutzt dann einen Store-Fallback. Wirft nie.
export async function getManagementURL(): Promise<string | null> {
  if (!Purchases || !purchasesApiKey()) return null;
  try {
    const info = await purchaseAccount().readCurrent(() => Purchases.getCustomerInfo()) as any;
    return info?.managementURL ?? null;
  } catch {
    return null;
  }
}

// ── Vereins-Abo (Spec 6, B3) ─────────────────────────────────────────────────
// Eigenes Offering «verein» (nicht «Current»): Die Abo-Seite für Active/Trainer bleibt
// unverändert. Die Gruppe geht nur als ID im Attribut `club_group_id` mit; der Server
// prüft Besitz und bindet das Abo fest. Kein Client-Ergebnis schaltet etwas frei.
export const CLUB_GROUP_ATTRIBUTE = 'club_group_id';

export interface ClubPackage {
  id: string; productId: string; tier: ClubTier; seats: number; period: ClubPeriod;
  priceString: string; raw: unknown;
}

/** Rein, testbar: Vereinspakete aus den Offerings (nur bekannte Vereinsprodukte). */
export function clubPackagesFromOfferings(offerings: any): ClubPackage[] {
  const pkgs: any[] = offerings?.all?.[CLUB_OFFERING]?.availablePackages ?? [];
  const out: ClubPackage[] = [];
  for (const p of pkgs) {
    const productId = p?.product?.identifier ?? '';
    const info = clubProductInfo(productId);
    if (!info) continue;
    out.push({ id: p.identifier, productId, tier: info.tier, seats: info.seats, period: info.period,
      priceString: p.product?.priceString ?? '', raw: p });
  }
  return out.sort((a, b) => clubRank(a) - clubRank(b) || (a.period === b.period ? 0 : a.period === 'monthly' ? -1 : 1));
}

export async function getClubPackages(): Promise<ClubPackage[]> {
  if (!Purchases || !purchasesApiKey()) return [];
  try {
    return clubPackagesFromOfferings(await purchaseAccount().readCurrent(() => Purchases.getOfferings()));
  } catch {
    return [];
  }
}

/** Rein: laufendes Vereinsprodukt aus activeSubscriptions (für den Android-Stufenwechsel). */
export function activeClubProductId(activeSubscriptions: unknown): string | null {
  const subs = Array.isArray(activeSubscriptions) ? activeSubscriptions : [];
  return subs.find((id): id is string => typeof id === 'string' && isClubStoreProduct(id)) ?? null;
}

export async function getActiveClubProductId(userId: string): Promise<string | null> {
  if (!Purchases || !purchasesApiKey()) return null;
  try {
    const info = await purchaseAccount().run(userId, () => Purchases.getCustomerInfo()) as any;
    return activeClubProductId(info?.activeSubscriptions);
  } catch {
    return null;
  }
}

/** Android: Wechsel nur zwischen Vereinsprodukten. Höher sofort (anteilig), tiefer ab nächster Periode. */
export function buildClubAndroidChange(platform: string, oldProductId: string | null | undefined, target: Pick<ClubPackage, 'productId' | 'tier' | 'seats'>) {
  if (platform !== 'android' || !oldProductId || oldProductId === target.productId) return null;
  const old = clubProductInfo(oldProductId);
  if (!old) return null;
  return { oldProductIdentifier: oldProductId, replacementMode: clubRank(target) >= clubRank(old) ? 'WITH_TIME_PRORATION' : 'DEFERRED' } as const;
}

export interface ClubPurchaseResult { ok: boolean; cancelled?: boolean; error?: string }

export async function buyClubPackage(pkg: ClubPackage, opts: { userId: string; groupId: string; oldProductId?: string | null }): Promise<ClubPurchaseResult> {
  if (!Purchases) return { ok: false, error: 'IAP_UNAVAILABLE' };
  try {
    const change = buildClubAndroidChange(Platform.OS, opts.oldProductId, pkg);
    await purchaseAccount().run(opts.userId, async () => {
      await Purchases.setAttributes({ [CLUB_GROUP_ATTRIBUTE]: opts.groupId });
      // Best effort: das SDK sendet offene Attribute ohnehin mit dem Kauf.
      try { await Purchases.syncAttributesAndOfferingsIfNeeded?.(); } catch { /* Kauf sendet die Attribute */ }
      return change ? Purchases.purchasePackage(pkg.raw, null, change) : Purchases.purchasePackage(pkg.raw);
    });
    return { ok: true };
  } catch (e: any) {
    if (e?.userCancelled) {
      void trackUsage('purchase_cancelled', 'club');
      return { ok: false, cancelled: true };
    }
    if (__DEV__) console.warn('[RevenueCat] club purchase failed', { platform: Platform.OS, product: pkg.productId, code: e?.code ?? null });
    return { ok: false, error: e?.message ?? 'PURCHASE_FAILED' };
  }
}
