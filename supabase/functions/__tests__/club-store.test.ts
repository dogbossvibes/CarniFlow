/**
 * Vereins-Abo Spec 6, Teil B2: Vereinsbelege → Eingabe für club_plan_store_apply_v1.
 * Persönlicher Pfad bleibt unverändert (siehe club-products-separation.test.ts).
 */
import { clubApplyReceipt, clubApplyInput, clubGroupAttribute, clubAttributeFromV2, clubSandboxOwners, clubTraceEvent, clubApplyStatuses, emptyClubTrace, type ClubObservation } from '../_shared/club-store.ts';
import { ownershipProvider, catalog, type ClubProof } from '../_shared/provider.ts';
import { reconcileOwned } from '../_shared/reconcile.ts';
import { planOwnership } from '../_shared/ownership.ts';

const uid = '22222222-2222-4222-8222-222222222222';
const group = '10000000-0000-4000-8000-000000000001';
const now = Date.parse('2026-12-05T08:00:00Z');
const start = Date.parse('2026-11-20T10:00:00Z');
const end = Date.parse('2026-12-20T10:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();

function obs(over: Partial<ClubObservation> = {}): ClubObservation {
  return { key: 'k', id: 'sub_c', owner: uid, store: 'app_store', environment: 'production', product: 'anyvo_club_12_monthly',
    periodStart: start, periodEnd: end, endsAt: end, status: 'active', renewal: 'will_renew', givesAccess: true, ...over };
}
const v1sub = (over: Record<string, unknown> = {}) => ({ store: 'app_store', is_sandbox: false, purchase_date: iso(start), expires_date: iso(end),
  refunded_at: null, grace_period_expires_date: null, ...over });

describe('Vereinsbeleg → Datenbank-Eingabe', () => {
  it('Stufe und Plätze nur aus der Server-Tabelle', () => {
    const r = clubApplyReceipt(obs(), {}, now)!;
    expect(r).toMatchObject({ tier: 'club', seatLimit: 12, activeUntilMs: end, periodEndMs: end, givesAccess: true, cancelAtPeriodEnd: false, refundedAtMs: null });
    expect(clubApplyReceipt(obs({ product: 'anyvo_clubplus_60:yearly', store: 'play_store' }), {}, now)).toMatchObject({ tier: 'club_plus', seatLimit: 60 });
  });
  it('kein Vereinsprodukt → nichts', () => {
    expect(clubApplyReceipt(obs({ product: 'anyvo_active_monthly_10' }), {}, now)).toBeNull();
  });
  it('Kündigung ist nur ein Vermerk', () => {
    expect(clubApplyReceipt(obs({ renewal: 'will_not_renew' }), {}, now)).toMatchObject({ cancelAtPeriodEnd: true, activeUntilMs: end });
  });
  it('früh verlängert: neues Ende aus V2', () => {
    const later = end + 30 * 864e5;
    expect(clubApplyReceipt(obs({ renewal: 'has_already_renewed', endsAt: later }), {}, now)?.activeUntilMs).toBe(later);
  });
  it('Kulanzfrist aus V1 desselben Produkts', () => {
    const grace = end + 6 * 864e5;
    const r = clubApplyReceipt(obs({ status: 'in_grace_period' }), { anyvo_club_12_monthly: v1sub({ grace_period_expires_date: iso(grace) }) }, now);
    expect(r?.activeUntilMs).toBe(grace);
  });
  it('kein Zugang mehr → Ende spätestens jetzt', () => {
    expect(clubApplyReceipt(obs({ givesAccess: false }), {}, now)?.activeUntilMs).toBe(now);
  });
  it('Erstattung aus V1, nur passender Store und Umgebung', () => {
    const refunded = now - 60_000;
    expect(clubApplyReceipt(obs({ givesAccess: false }), { anyvo_club_12_monthly: v1sub({ refunded_at: iso(refunded) }) }, now)?.refundedAtMs).toBe(refunded);
    expect(clubApplyReceipt(obs(), { anyvo_club_12_monthly: v1sub({ refunded_at: iso(refunded), store: 'play_store' }) }, now)?.refundedAtMs).toBeNull();
    expect(clubApplyReceipt(obs(), { anyvo_club_12_monthly: v1sub({ refunded_at: iso(refunded), is_sandbox: true }) }, now)?.refundedAtMs).toBeNull();
  });
  it('V2-Attribut nur als UUID und nur club_group_id', () => {
    expect(clubAttributeFromV2([{ object: 'customer.attribute', name: 'club_group_id', value: group }])).toBe(group);
    expect(clubAttributeFromV2([{ object: 'customer.attribute', name: 'club_group_id', value: 'HSV Musterdorf' }])).toBeNull();
    expect(clubAttributeFromV2([{ object: 'customer.attribute', name: '$email', value: group }])).toBeNull();
    expect(clubAttributeFromV2([null, 'x', 3])).toBeNull();
  });
  it('Attribut nur als UUID', () => {
    expect(clubGroupAttribute({ subscriber_attributes: { club_group_id: { value: group.toUpperCase() } } })).toBe(group);
    expect(clubGroupAttribute({ subscriber_attributes: { club_group_id: { value: 'HSV Musterdorf' } } })).toBeNull();
    expect(clubGroupAttribute({})).toBeNull();
  });
  it('nur Belege dieser Person; keine → null', () => {
    const input = clubApplyInput(uid, [obs(), obs({ owner: 'x', key: 'k2' })], { subscriptions: {}, subscriber_attributes: { club_group_id: { value: group } } }, now);
    expect(input).toMatchObject({ owner: uid, attribute: group });
    expect(input?.receipts).toHaveLength(1);
    expect(clubApplyInput(uid, [], {}, now)).toBeNull();
  });
  it('Sandbox-Testkonten nur als UUID-Liste', () => {
    expect([...clubSandboxOwners(` ${uid}, nope ,`)]).toEqual([uid]);
    expect(clubSandboxOwners(undefined).size).toBe(0);
  });
});

// ── V2/V1 gestellt: Kauf Verein 12 mit Gruppen-Attribut ───────────────────────
type Sub = { id: string; product: string; storeProduct: string; environment?: string; givesAccess?: boolean; entitlement: string };
function fakeRevenueCat(subs: Sub[], v1Body: unknown, v2Attributes?: unknown[]) {
  const p = `/v2/projects/${catalog.project}/`;
  const routes = new Map<string, unknown>();
  const list = (items: unknown[]) => ({ object: 'list', items, next_page: null });
  routes.set(`${p}customers/${uid}/subscriptions`, list(subs.map(s => ({ object: 'subscription', id: s.id }))));
  routes.set(`${p}customers/${uid}/aliases`, list([]));
  if (v2Attributes) routes.set(`${p}customers/${uid}/attributes`, list(v2Attributes));
  for (const s of subs) {
    routes.set(`${p}subscriptions/${s.id}`, { object: 'subscription', id: s.id, environment: s.environment ?? 'production', gives_access: s.givesAccess ?? true,
      customer_id: uid, product_id: s.product, store: 'app_store', current_period_starts_at: start, current_period_ends_at: end, ends_at: end,
      status: 'active', auto_renewal_status: 'will_renew' });
    routes.set(`${p}products/${s.product}`, { object: 'product', id: s.product, type: 'subscription', store_identifier: s.storeProduct, app_id: 'app8ff9cf8027' });
    routes.set(`${p}subscriptions/${s.id}/entitlements`, list([{ object: 'entitlement', project_id: catalog.project, lookup_key: s.entitlement }]));
  }
  routes.set(`/v1/subscribers/${uid}`, v1Body);
  return (async (input: string | URL | Request) => {
    const body = routes.get(new URL(String(input)).pathname);
    return body ? new Response(JSON.stringify(body), { status: 200 }) : new Response('{}', { status: 404 });
  }) as typeof fetch;
}
const v1Body = (subs: Record<string, unknown>, ents: Record<string, string>, attr: string | null = group) => ({
  request_date_ms: now,
  subscriber: {
    subscriptions: subs,
    entitlements: Object.fromEntries(Object.entries(ents).map(([n, prod]) => [n, { product_identifier: prod, expires_date: iso(end), grace_period_expires_date: null }])),
    ...(attr ? { subscriber_attributes: { club_group_id: { value: attr, updated_at_ms: now } } } : {}),
  },
});
const state = { accounts: [{ uid, version: 'v1' }], bindings: [] };
const clubSub: Sub = { id: 'sub_b2_club', product: 'prod_b2_club12', storeProduct: 'anyvo_club_12_monthly', entitlement: 'club' };

describe('Provider sammelt Vereinsbelege getrennt', () => {
  it('Kauf Verein 12 → eine Eingabe mit Attribut, keine persönlichen Belege', async () => {
    const fetcher = fakeRevenueCat([clubSub], v1Body({ anyvo_club_12_monthly: v1sub() }, { club: 'anyvo_club_12_monthly' }));
    const proof = await ownershipProvider('v1', 'v2', fetcher, () => now).collect([uid], state, { [uid]: 'l' });
    expect(proof.receipts).toEqual([]);
    const club = proof.club as ClubProof;
    expect(club.incomplete).toBe(false);
    expect(club.inputs).toHaveLength(1);
    expect(club.inputs[0]).toMatchObject({ owner: uid, attribute: group });
    expect(club.inputs[0].receipts[0]).toMatchObject({ tier: 'club', seatLimit: 12, environment: 'production', givesAccess: true, activeUntilMs: end });
    expect(club.inputs[0].receipts[0].storeKey).toBe(`["${catalog.project}", "app8ff9cf8027", "app_store", "production", "sub_b2_club"]`);
  });
  it('V1 ohne Attribut: Gruppe aus V2 nachgelesen', async () => {
    const attrs = [{ object: 'customer.attribute', name: 'club_group_id', value: group.toUpperCase(), updated_at: now }];
    const fetcher = fakeRevenueCat([clubSub], v1Body({ anyvo_club_12_monthly: v1sub() }, { club: 'anyvo_club_12_monthly' }, null), attrs);
    const club = (await ownershipProvider('v1', 'v2', fetcher, () => now).collect([uid], state, { [uid]: 'l' })).club as ClubProof;
    expect(club.inputs[0]).toMatchObject({ owner: uid, attribute: group });
    expect(club.trace?.attribute).toEqual({ v1: 0, v2: 1, missing: 0, v2Error: 0 });
  });
  it('V1 ohne Attribut, V2 nicht lesbar: Beleg bleibt (wartet auf Zuordnung), kein Abbruch', async () => {
    const fetcher = fakeRevenueCat([clubSub], v1Body({ anyvo_club_12_monthly: v1sub() }, { club: 'anyvo_club_12_monthly' }, null));
    const proof = await ownershipProvider('v1', 'v2', fetcher, () => now).collect([uid], state, { [uid]: 'l' });
    const club = proof.club as ClubProof;
    expect(club.inputs[0]).toMatchObject({ owner: uid, attribute: null });
    expect(club.incomplete).toBe(false);
    expect(club.trace?.attribute).toEqual({ v1: 0, v2: 0, missing: 0, v2Error: 1 });
  });
  it('V1 mit Attribut: kein V2-Aufruf nötig', async () => {
    const fetcher = fakeRevenueCat([clubSub], v1Body({ anyvo_club_12_monthly: v1sub() }, { club: 'anyvo_club_12_monthly' }));
    const club = (await ownershipProvider('v1', 'v2', fetcher, () => now).collect([uid], state, { [uid]: 'l' })).club as ClubProof;
    expect(club.trace?.attribute).toEqual({ v1: 1, v2: 0, missing: 0, v2Error: 0 });
  });
  it('erstattetes Vereins-Abo (kein Zugang mehr) wird trotzdem gemeldet', async () => {
    const refunded = now - 60_000;
    const sub = { ...clubSub, id: 'sub_b2_refund', givesAccess: false };
    const fetcher = fakeRevenueCat([sub], v1Body({ anyvo_club_12_monthly: v1sub({ refunded_at: iso(refunded) }) }, {}));
    const club = (await ownershipProvider('v1', 'v2', fetcher, () => now).collect([uid], state, { [uid]: 'l' })).club as ClubProof;
    expect(club.inputs[0].receipts[0]).toMatchObject({ givesAccess: false, refundedAtMs: refunded, activeUntilMs: now });
  });
  it('Sandbox: ohne Freigabe nichts, mit Freigabe als Sandbox', async () => {
    const sub = { ...clubSub, id: 'sub_b2_sbx', environment: 'sandbox' };
    const body = v1Body({ anyvo_club_12_monthly: v1sub({ is_sandbox: true }) }, { club: 'anyvo_club_12_monthly' });
    const off = (await ownershipProvider('v1', 'v2', fakeRevenueCat([sub], body), () => now).collect([uid], state, { [uid]: 'l' })).club as ClubProof;
    expect(off.inputs).toEqual([]);
    expect(off.trace).toMatchObject({ sandboxOwners: 0, subscriptions: { sandbox: 1 }, sandboxSkip: { noOwnerList: 1 }, observed: { sandbox: 0 } });
    const other = (await ownershipProvider('v1', 'v2', fakeRevenueCat([sub], body), () => now, { sandboxOwners: new Set([group]) })
      .collect([uid], state, { [uid]: 'l' })).club as ClubProof;
    expect(other.trace?.sandboxSkip.ownerNotAllowed).toBe(1);
    const on = (await ownershipProvider('v1', 'v2', fakeRevenueCat([sub], body), () => now, { sandboxOwners: new Set([uid]) })
      .collect([uid], state, { [uid]: 'l' })).club as ClubProof;
    expect(on.inputs[0].receipts[0].environment).toBe('sandbox');
    expect(on.trace).toMatchObject({ sandboxOwners: 1, observed: { sandbox: 1, production: 0 } });
  });
  it('Lesefehler bei einem beendeten Beleg ändert nichts (weder persönlich noch Verein)', async () => {
    const old = { ...clubSub, id: 'sub_b2_old', product: 'prod_b2_broken', givesAccess: false };
    const base = fakeRevenueCat([old], v1Body({}, {}));
    const fetcher = (async (input: string | URL | Request) =>
      String(input).includes('/products/prod_b2_broken') ? new Response('{}', { status: 500 }) : base(input)) as typeof fetch;
    const proof = await ownershipProvider('v1', 'v2', fetcher, () => now).collect([uid], state, { [uid]: 'l' });
    expect(proof.receipts).toEqual([]);
    expect(proof.club).toMatchObject({ inputs: [], incomplete: false, trace: { readError: 1 } });
  });
});

describe('Ablauf: persönliches Ergebnis zuerst, Verein danach getrennt', () => {
  const deps = (applyClub: (c: unknown) => Promise<void>, calls: string[]) => ({
    catalog, now: () => now,
    state: async () => state,
    discover: async () => [] as string[],
    acquire: async () => 'l', release: async () => {},
    collect: async () => ({ accounts: [{ uid, version: 'v1', lease: 'l', fetchedAt: now, complete: true, aliases: [], v1Plan: 'newbie', v1Product: null, v1Store: null, v1PurchaseAt: null, v1ExpiresAt: null }],
      receipts: [], snapshots: {}, club: { inputs: [], incomplete: false } }),
    apply: async () => { calls.push('personal'); return { [uid]: { verified: true } }; },
    applyClub: async (c: unknown) => { calls.push('club'); await applyClub(c); },
  });
  it('Reihenfolge persönlich → Verein', async () => {
    const calls: string[] = [];
    expect(await reconcileOwned([uid], deps(async () => {}, calls))).toEqual({ [uid]: { verified: true } });
    expect(calls).toEqual(['personal', 'club']);
  });
  it('Fehler im Vereinsteil: persönlich ist schon gespeichert, Aufruf scheitert (Webhook wiederholt)', async () => {
    const calls: string[] = [];
    await expect(reconcileOwned([uid], deps(async () => { throw new Error('CLUB_OBSERVATION_INCOMPLETE'); }, calls))).rejects.toThrow('CLUB_OBSERVATION_INCOMPLETE');
    expect(calls).toEqual(['personal', 'club']);
  });
  it('planOwnership bleibt für reinen Vereinskauf unverändert gültig', () => {
    expect(() => planOwnership([{ uid, version: 'v1', lease: 'l', fetchedAt: now, complete: true, aliases: [], v1Plan: 'newbie', v1Product: null, v1Store: null, v1PurchaseAt: null, v1ExpiresAt: null }], [], [], catalog, now)).not.toThrow();
  });
});

describe('Diagnose club_store_trace (nur Zähler, keine IDs)', () => {
  it('schweigt bei rein persönlichem Abgleich', () => {
    expect(clubTraceEvent(emptyClubTrace(2), [], [], false)).toBeNull();
    expect(clubTraceEvent(undefined, [], [], false)).toBeNull();
  });
  it('meldet Sandbox-Beleg mit Zählern und Status-Wörtern, ohne IDs', () => {
    const t = emptyClubTrace(2); t.subscriptions.sandbox = 1; t.observed.sandbox = 1;
    const input = { owner: uid, attribute: group, receipts: [] as never[] };
    const e = clubTraceEvent(t, [input], ['bound'], false);
    expect(e).toMatchObject({ event: 'club_store_trace', sandboxOwners: 2, inputs: 1, withAttribute: 1, results: ['bound'], incomplete: false });
    const text = JSON.stringify(e);
    expect(text).not.toContain(uid);
    expect(text).not.toContain(group);
  });
  it('liest nur gültige Status-Wörter aus der Datenbankantwort', () => {
    expect(clubApplyStatuses({ version: 1, results: [{ status: 'pending_assignment' }, { status: 'x y' }, {}] })).toEqual(['pending_assignment']);
    expect(clubApplyStatuses(null)).toEqual([]);
  });
});
