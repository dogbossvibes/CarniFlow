/**
 * Active-Jahresabo (Entscheid 08.12.2026, Jahr = 11 Monatspreise).
 * Apple: anyvo_active_yearly in der Active-Gruppe. Google: Basisplan `yearly` im
 * bestehenden Abo anyvo_active_monthly_10. Beide hängen am bestehenden Active-
 * Entitlement und schalten genau denselben Plan `active` frei wie das Monatsabo.
 */
import { normalizeAuthority } from '../_shared/normalizer.ts';
import { catalog } from '../_shared/provider.ts';
import { isClubProduct } from '../_shared/club-products.ts';
import { planOfRevenueCatProduct } from '../_shared/revenuecat-webhook';

const now = Date.parse('2026-12-08T08:00:00Z');
const start = Date.parse('2026-12-01T10:00:00Z');
const end = Date.parse('2027-12-01T10:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();
const ENT = 'anyvo_active_monthly_10';

function v1(product: string, store = 'app_store', over: Record<string, unknown> = {}) {
  return {
    request_date_ms: now,
    subscriber: {
      subscriptions: { [product]: { store, is_sandbox: false, purchase_date: iso(start), expires_date: iso(end), period_type: 'normal',
        unsubscribe_detected_at: null, refunded_at: null, grace_period_expires_date: null, ...over } },
      entitlements: { [ENT]: { product_identifier: product, expires_date: iso(end), grace_period_expires_date: null } },
    },
  };
}

describe('Active-Jahresabo auf dem Server', () => {
  it('Apple-Jahresprodukt → Active', () => {
    const s = normalizeAuthority(v1('anyvo_active_yearly'), now);
    expect(s.plan).toBe('active');
    expect(s.productId).toBe('anyvo_active_yearly');
  });
  it('Google-Basisplan yearly → Active, kanonisch als Jahresprodukt', () => {
    const s = normalizeAuthority(v1('anyvo_active_monthly_10:yearly', 'play_store'), now);
    expect(s.plan).toBe('active');
    expect(s.productId).toBe('anyvo_active_yearly');
  });
  it('erstattetes Jahresabo gibt keinen Zugang', () => {
    const s = normalizeAuthority(v1('anyvo_active_yearly', 'app_store', { refunded_at: iso(now - 1000) }), now);
    expect(s.plan).toBe('newbie');
  });
  it('Katalog: Jahresprodukt am bestehenden Active-Entitlement, kein Vereinsprodukt', () => {
    expect(catalog.products.anyvo_active_yearly).toEqual({ plan: 'active', entitlement: ENT });
    expect(isClubProduct('anyvo_active_yearly')).toBe(false);
    expect(isClubProduct('anyvo_active_monthly_10:yearly')).toBe(false);
  });
  it('Webhook ordnet beide IDs Active zu, Monatsabo unverändert', () => {
    expect(planOfRevenueCatProduct('anyvo_active_yearly')).toBe('active');
    expect(planOfRevenueCatProduct('anyvo_active_monthly_10:yearly')).toBe('active');
    expect(planOfRevenueCatProduct('anyvo_active_monthly_10')).toBe('active');
    expect(planOfRevenueCatProduct('anyvo_trainer_yearly')).toBeNull();
  });
});
