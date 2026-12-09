import {
  PRODUCT_IDS, activePeriodOfProduct, activeProductForPeriod, canSwitchActivePeriodInApp, yearlyFreeMonths, planOfProduct,
} from '../plans';
import { canonicalStoreProduct, planFromCustomerInfo, personalStoreProductId } from '@/lib/purchases';

describe('Active monatlich / jährlich', () => {
  it('Produkt ↔ Laufzeit', () => {
    expect(activeProductForPeriod('yearly')).toBe('anyvo_active_yearly');
    expect(activeProductForPeriod('monthly')).toBe(PRODUCT_IDS.activeMonthly);
    expect(activePeriodOfProduct('anyvo_active_yearly')).toBe('yearly');
    expect(activePeriodOfProduct(PRODUCT_IDS.activeMonthly)).toBe('monthly');
    expect(activePeriodOfProduct(PRODUCT_IDS.trainerMonthly)).toBeNull();
    expect(activePeriodOfProduct(null)).toBeNull();
    expect(planOfProduct(PRODUCT_IDS.activeYearly)).toBe('active');
  });
  it('Google-Basisplan wird kanonisch, Monats-Basisplan unverändert', () => {
    expect(canonicalStoreProduct('anyvo_active_monthly_10:yearly')).toBe('anyvo_active_yearly');
    expect(canonicalStoreProduct('anyvo_active_monthly_10:anyvo-active-monthly-400')).toBe('anyvo_active_monthly_10');
  });
  it('Jahresabo im Store zählt als Active (Entitlement und aktive Abos)', () => {
    expect(planFromCustomerInfo({ entitlements: { active: {} }, activeSubscriptions: ['anyvo_active_yearly'] })).toBe('active');
    expect(planFromCustomerInfo({ entitlements: { active: {} }, activeSubscriptions: ['anyvo_active_monthly_10:yearly'] })).toBe('active');
    expect(personalStoreProductId(['anyvo_club_6_monthly', 'anyvo_active_monthly_10:yearly'])).toBe('anyvo_active_monthly_10:yearly');
  });
  it('Laufzeitwechsel in der App nur store-sicher', () => {
    expect(canSwitchActivePeriodInApp('monthly', 'yearly', 'ios')).toBe(true);
    expect(canSwitchActivePeriodInApp('yearly', 'monthly', 'ios')).toBe(true);
    expect(canSwitchActivePeriodInApp('monthly', 'yearly', 'android')).toBe(true);
    expect(canSwitchActivePeriodInApp('yearly', 'monthly', 'android')).toBe(false);
    expect(canSwitchActivePeriodInApp('yearly', 'yearly', 'ios')).toBe(false);
    expect(canSwitchActivePeriodInApp(null, 'yearly', 'ios')).toBe(false);
  });
  it('geschenkte Monate aus Store-Preisen', () => {
    expect(yearlyFreeMonths(5, 55)).toBe(1);
    expect(yearlyFreeMonths(5, 50)).toBe(2);
    expect(yearlyFreeMonths(4.99, 54.99)).toBe(1);
    expect(yearlyFreeMonths(5, 60)).toBe(0);
    expect(yearlyFreeMonths(5, 70)).toBe(0);
    expect(yearlyFreeMonths(undefined, 55)).toBeNull();
    expect(yearlyFreeMonths(0, 55)).toBeNull();
  });
});
