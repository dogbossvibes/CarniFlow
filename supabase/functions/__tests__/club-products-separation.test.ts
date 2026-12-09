/**
 * Vereins-Abo Spec 6, Teil B1: Vereinsprodukte sind vom persönlichen Abo getrennt.
 *
 * Vorher liess ein aktives Vereins-Abo die persönliche Prüfung scheitern
 * (UNMAPPED_PROVIDER_AUTHORITY im Normalizer, PROVIDER_PRODUCT im V2-Abgleich):
 * Das persönliche Active derselben Person wäre «ausstehend» geblieben.
 */
import { normalizeAuthority } from '../_shared/normalizer.ts';
import { ownershipProvider, catalog } from '../_shared/provider.ts';
import { planOwnership } from '../_shared/ownership.ts';
import { CLUB_PRODUCTS, CLUB_ENTITLEMENT, clubProductOf, isClubProduct } from '../_shared/club-products.ts';
import { createRevenueCatWebhookHandler } from '../_shared/revenuecat-webhook';
import { CLUB_STORE_PRODUCT_IDS, CLUB_ENTITLEMENT as CLIENT_CLUB_ENTITLEMENT } from '@/features/subscription/clubProducts';

const uid = '11111111-1111-4111-8111-111111111111';
const now = Date.parse('2026-12-05T08:00:00Z');
const start = Date.parse('2026-11-20T10:00:00Z');
const end = Date.parse('2026-12-20T10:00:00Z');
const active = 'anyvo_active_monthly_10';
const club = 'anyvo_club_6_monthly';
const iso = (ms: number) => new Date(ms).toISOString();

function v1Sub(over: Record<string, unknown> = {}) {
  return { store: 'app_store', is_sandbox: false, purchase_date: iso(start), expires_date: iso(end), period_type: 'normal',
    unsubscribe_detected_at: null, refunded_at: null, grace_period_expires_date: null, ...over };
}
function v1(subs: Record<string, Record<string, unknown>>, ents: Record<string, string>) {
  return {
    request_date_ms: now,
    subscriber: {
      subscriptions: subs,
      entitlements: Object.fromEntries(Object.entries(ents).map(([name, product]) =>
        [name, { product_identifier: product, expires_date: subs[product]?.expires_date ?? iso(end), grace_period_expires_date: null }])),
    },
  };
}

describe('Produktliste Verein', () => {
  it('kennt 7 Stufen × monatlich/jährlich für Apple und Google', () => {
    expect(Object.keys(CLUB_PRODUCTS)).toHaveLength(28);
    expect(clubProductOf('anyvo_club_6_monthly')).toEqual({ tier: 'club', seatLimit: 6, period: 'monthly' });
    expect(clubProductOf('anyvo_clubplus_60:yearly')).toEqual({ tier: 'club_plus', seatLimit: 60, period: 'yearly' });
    expect(clubProductOf('anyvo_club_12_yearly')?.seatLimit).toBe(12);
    expect(clubProductOf('anyvo_clubplus_30_monthly')?.tier).toBe('club_plus');
    expect(clubProductOf('anyvo_clubplus_6_monthly')).toEqual({ tier: 'club_plus', seatLimit: 6, period: 'monthly' });
    expect(clubProductOf('anyvo_clubplus_6:yearly')).toEqual({ tier: 'club_plus', seatLimit: 6, period: 'yearly' });
  });
  it('rät nicht über Präfixe und kennt keine persönlichen Produkte', () => {
    for (const id of ['anyvo_club_7_monthly', 'anyvo_club_6', 'anyvo_club_6_monthly_x', active, 'anyvo_trainer_monthly_30.00', '', 'toString', null]) {
      expect(isClubProduct(id)).toBe(false);
    }
  });
  it('App und Server nutzen dieselbe Liste und dasselbe Entitlement', () => {
    expect([...CLUB_STORE_PRODUCT_IDS].sort()).toEqual(Object.keys(CLUB_PRODUCTS).sort());
    expect(CLIENT_CLUB_ENTITLEMENT).toBe(CLUB_ENTITLEMENT);
  });
  it('überschneidet sich nicht mit dem persönlichen Katalog', () => {
    for (const id of Object.keys(catalog.products)) expect(isClubProduct(id)).toBe(false);
  });
});

describe('Normalizer (V1): Vereins-Abo zählt nie im persönlichen Plan', () => {
  it('Active + Verein aktiv → Active bleibt Active', () => {
    const s = normalizeAuthority(v1({ [active]: v1Sub(), [club]: v1Sub() }, { [active]: active, [CLUB_ENTITLEMENT]: club }), now);
    expect(s.plan).toBe('active');
    expect(s.productId).toBe(active);
  });
  it('nur Verein aktiv → Newbie ohne Fehler (vorher UNMAPPED_PROVIDER_AUTHORITY)', () => {
    const s = normalizeAuthority(v1({ [club]: v1Sub() }, { [CLUB_ENTITLEMENT]: club }), now);
    expect(s.plan).toBe('newbie');
    expect(s.terminalEvidence).toEqual([]);
  });
  it('Google-Basisplan des Vereins wird ebenso übersprungen', () => {
    const s = normalizeAuthority(v1({ 'anyvo_clubplus_15:yearly': v1Sub({ store: 'play_store' }) }, { [CLUB_ENTITLEMENT]: 'anyvo_clubplus_15:yearly' }), now);
    expect(s.plan).toBe('newbie');
  });
  it('erstattetes Vereins-Abo hat keinen Einfluss auf Active', () => {
    const s = normalizeAuthority(v1({ [active]: v1Sub(), [club]: v1Sub({ refunded_at: iso(now - 1000) }) }, { [active]: active }), now);
    expect(s.plan).toBe('active');
    expect(s.terminalEvidence).toEqual([]);
  });
  it('ein unbekanntes, aktives Nicht-Vereins-Produkt bleibt fail-closed', () => {
    expect(() => normalizeAuthority(v1({ anyvo_unknown_monthly: v1Sub() }, {}), now)).toThrow('UNMAPPED_PROVIDER_AUTHORITY');
  });
  it('Vereinsprodukt an einem persönlichen Entitlement bleibt fail-closed (Fehlkonfiguration)', () => {
    expect(() => normalizeAuthority(v1({ [club]: v1Sub() }, { pro: club }), now)).toThrow('UNMAPPED_PROVIDER_PRODUCT');
  });
});

// ── V2-Abgleich mit gestellten RevenueCat-Antworten (nur GET) ───────────────
type Sub = { id: string; product: string; storeProduct: string; store?: string; app?: string; entitlement: string };
function fakeRevenueCat(subs: Sub[], v1Body: unknown) {
  const p = `/v2/projects/${catalog.project}/`;
  const routes = new Map<string, unknown>();
  const list = (items: unknown[]) => ({ object: 'list', items, next_page: null });
  routes.set(`${p}customers/${uid}/subscriptions`, list(subs.map(s => ({ object: 'subscription', id: s.id }))));
  routes.set(`${p}customers/${uid}/aliases`, list([]));
  for (const s of subs) {
    routes.set(`${p}subscriptions/${s.id}`, { object: 'subscription', id: s.id, environment: 'production', gives_access: true, customer_id: uid,
      product_id: s.product, store: s.store ?? 'app_store', current_period_starts_at: start, current_period_ends_at: end, ends_at: end,
      status: 'active', auto_renewal_status: 'will_renew' });
    routes.set(`${p}products/${s.product}`, { object: 'product', id: s.product, type: 'subscription', store_identifier: s.storeProduct, app_id: s.app ?? 'app8ff9cf8027' });
    routes.set(`${p}subscriptions/${s.id}/entitlements`, list([{ object: 'entitlement', project_id: catalog.project, lookup_key: s.entitlement }]));
  }
  routes.set(`/v1/subscribers/${uid}`, v1Body);
  return (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    const body = routes.get(url.pathname);
    if (!body) return new Response('{}', { status: 404 });
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
}
const state = { accounts: [{ uid, version: 'v1' }], bindings: [] };

describe('V2-Abgleich: Vereinsbeleg ist kein persönlicher Beleg', () => {
  const activeSub: Sub = { id: 'sub_active', product: 'prod_active', storeProduct: active, entitlement: active };
  const clubSub: Sub = { id: 'sub_club', product: 'prod_club', storeProduct: club, entitlement: CLUB_ENTITLEMENT };

  it('Active + Verein → nur der Active-Beleg, Planer bestätigt Active', async () => {
    const fetcher = fakeRevenueCat([activeSub, clubSub], v1({ [active]: v1Sub(), [club]: v1Sub() }, { [active]: active, [CLUB_ENTITLEMENT]: club }));
    const provider = ownershipProvider('v1', 'v2', fetcher, () => now);
    const proof = await provider.collect([uid], state, { [uid]: 'lease' });
    expect(proof.receipts.map(r => r.product)).toEqual([active]);
    expect(proof.accounts[0].v1Plan).toBe('active');
    expect(() => planOwnership(proof.accounts, proof.receipts, [], catalog, now)).not.toThrow();
  });
  it('nur Verein → keine persönlichen Belege, Newbie stimmt mit V1 überein (vorher PROVIDER_PRODUCT)', async () => {
    const fetcher = fakeRevenueCat([clubSub], v1({ [club]: v1Sub() }, { [CLUB_ENTITLEMENT]: club }));
    const provider = ownershipProvider('v1', 'v2', fetcher, () => now);
    const proof = await provider.collect([uid], state, { [uid]: 'lease' });
    expect(proof.receipts).toEqual([]);
    expect(proof.accounts[0].v1Plan).toBe('newbie');
    expect(() => planOwnership(proof.accounts, proof.receipts, [], catalog, now)).not.toThrow();
  });
  it('Google-Vereins-Basisplan wird ebenso übersprungen', async () => {
    const g: Sub = { id: 'sub_g', product: 'prod_g', storeProduct: 'anyvo_club_20:monthly', store: 'play_store', app: 'appb5d35dd723', entitlement: CLUB_ENTITLEMENT };
    const fetcher = fakeRevenueCat([g], v1({ 'anyvo_club_20:monthly': v1Sub({ store: 'play_store' }) }, { [CLUB_ENTITLEMENT]: 'anyvo_club_20:monthly' }));
    const proof = await ownershipProvider('v1', 'v2', fetcher, () => now).collect([uid], state, { [uid]: 'lease' });
    expect(proof.receipts).toEqual([]);
  });
  it('unbekanntes Nicht-Vereins-Produkt bleibt fail-closed', async () => {
    const odd: Sub = { id: 'sub_x', product: 'prod_x', storeProduct: 'anyvo_unknown_monthly', entitlement: 'x' };
    const fetcher = fakeRevenueCat([odd], v1({}, {}));
    await expect(ownershipProvider('v1', 'v2', fetcher, () => now).observe([uid], state)).rejects.toThrow('PROVIDER_PRODUCT');
  });
});

describe('Alter Webhook (nicht deployt): Vereinsablauf entzieht nie das persönliche Abo', () => {
  it('EXPIRATION eines Vereinsprodukts schreibt nichts', async () => {
    const calls: unknown[] = [];
    const admin = { from: () => ({ update: () => ({ eq: async () => { calls.push('update'); } }), upsert: async () => { calls.push('upsert'); } }), rpc: async () => { calls.push('rpc'); return { data: null }; } };
    const handler = createRevenueCatWebhookHandler({ expectedStore: 'app_store', env: { get: (k) => k === 'RC_WEBHOOK_SECRET' ? 'secret' : 'x' }, createAdmin: () => admin });
    const res = await handler(new Request('https://example.test', { method: 'POST', headers: { Authorization: 'secret' },
      body: JSON.stringify({ event: { type: 'EXPIRATION', app_user_id: uid, product_id: club, store: 'APP_STORE' } }) }));
    expect(await res.json()).toMatchObject({ ignored: 'club_product' });
    expect(calls).toEqual([]);
  });
});
