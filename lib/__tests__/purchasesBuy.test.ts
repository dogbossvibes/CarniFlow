
import Purchases from 'react-native-purchases';
import { Platform } from 'react-native';
import type { PurchasePackage } from '@/lib/purchases';
jest.mock('@/lib/supabase', () => ({supabase:{auth:{getSession:async()=>({data:{session:{user:{id:'A'}}},error:null}),getUser:async()=>({data:{user:{id:'A'}},error:null}),onAuthStateChange:jest.fn()}}}));
process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY = 'appl_synthetic';
process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY = 'goog_synthetic';
// eslint-disable-next-line @typescript-eslint/no-require-imports -- keys set before isolated SDK module load.
const {buyPackage, purchaseFailureReason, trialDaysForPackage} = require('@/lib/purchases') as typeof import('@/lib/purchases');

// react-native-purchases mocken → lib/purchases.ts erhält diese Default-Instanz.
jest.mock('react-native-purchases', () => ({
  __esModule: true,
  default: {
    purchasePackage: jest.fn(),
    getCustomerInfo: jest.fn(),
    getOfferings: jest.fn(),
    restorePurchases: jest.fn(),
    configure: jest.fn(),
    isConfigured: jest.fn(async()=>true),
    getAppUserID: jest.fn(async()=>'A'),
    logIn: jest.fn(),
  },
}));

const mockPP = Purchases.purchasePackage as unknown as jest.Mock;

// CustomerInfo mit aktivem Trainer-Entitlement → fromInfo() liefert ok:true.
const okInfo = {
  entitlements: { active: { trainer: { expirationDate: '2030-01-01' } } },
  activeSubscriptions: [],
  allPurchasedProductIdentifiers: [],
};

const setPlatform = (os: string) => { (Platform as unknown as { OS: string }).OS = os; };

const pkg: PurchasePackage = {
  id: 'p', offeringId: 'o', title: 't', priceString: '', packageType: '',
  productId: 'anyvo_trainer_monthly_30.00', tier: 'trainer', raw: { RAW: true },
};

describe('buyPackage — Android Product-Change Wiring', () => {
  beforeEach(() => { mockPP.mockReset(); mockPP.mockResolvedValue({ customerInfo: okInfo }); });
  afterEach(() => setPlatform('ios'));

  it('Android Active→Trainer: übergibt oldProductIdentifier + WITH_TIME_PRORATION (3. Argument)', async () => {
    setPlatform('android');
    await buyPackage(pkg, { userId: 'A', oldProductIdentifier: 'anyvo_active_monthly_10' });
    expect(mockPP).toHaveBeenCalledWith(pkg.raw, null, {
      oldProductIdentifier: 'anyvo_active_monthly_10',
      replacementMode: 'WITH_TIME_PRORATION',
    });
  });

  it('Android Founder→Trainer: übergibt den Founder-Identifier als oldProductIdentifier', async () => {
    setPlatform('android');
    await buyPackage(pkg, { userId: 'A', oldProductIdentifier: 'anyvo_founder_active_monthly_8.00' });
    expect(mockPP).toHaveBeenCalledWith(pkg.raw, null, {
      oldProductIdentifier: 'anyvo_founder_active_monthly_8.00',
      replacementMode: 'WITH_TIME_PRORATION',
    });
  });

  it('Android Neukauf (Newbie→bezahlt, kein alter Identifier): normaler Kauf ohne Change-Info', async () => {
    setPlatform('android');
    await buyPackage(pkg, { userId: 'A' });
    expect(mockPP).toHaveBeenCalledWith(pkg.raw);
    expect(mockPP.mock.calls[0]).toHaveLength(1);
  });

  it('iOS-Wechsel: KEINE Change-Info (unverändert), auch wenn oldProductIdentifier gesetzt', async () => {
    setPlatform('ios');
    await buyPackage(pkg, { userId: 'A', oldProductIdentifier: 'anyvo_active_monthly_10' });
    expect(mockPP).toHaveBeenCalledWith(pkg.raw);
    expect(mockPP.mock.calls[0]).toHaveLength(1);
  });

  it('Kauf-Fehler → ok:false mit Fehlermeldung', async () => {
    setPlatform('android');
    mockPP.mockRejectedValueOnce({ message: 'boom' });
    const res = await buyPackage(pkg, { userId: 'A', oldProductIdentifier: 'anyvo_active_monthly_10' });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('boom');
  });

  it('Nutzer-Abbruch → cancelled:true', async () => {
    setPlatform('android');
    mockPP.mockRejectedValueOnce({ userCancelled: true });
    const res = await buyPackage(pkg, { userId: 'A' });
    expect(res.cancelled).toBe(true);
  });
});

describe('Fehlergrund und Probezeit', () => {
  it('Codes stimmen mit dem RevenueCat-Paket überein', () => {
    // Echte Werte aus dem SDK, damit ein Update mit anderen Nummern hier auffällt.
    const { PURCHASES_ERROR_CODE: E } = jest.requireActual('@revenuecat/purchases-typescript-internal');
    expect(purchaseFailureReason(E.PAYMENT_PENDING_ERROR)).toBe('pending');
    expect(purchaseFailureReason(E.NETWORK_ERROR)).toBe('offline');
    expect(purchaseFailureReason(E.OFFLINE_CONNECTION_ERROR)).toBe('offline');
    expect(purchaseFailureReason(E.PRODUCT_ALREADY_PURCHASED_ERROR)).toBe('owned');
    expect(purchaseFailureReason(E.STORE_PROBLEM_ERROR)).toBe('other');
    expect(purchaseFailureReason(undefined)).toBe('other');
  });
  it('buyPackage gibt den Grund weiter, Abbruch bleibt Abbruch', async () => {
    mockPP.mockRejectedValueOnce({ code: '20', message: 'x' });
    expect(await buyPackage(pkg, { userId: 'A' })).toMatchObject({ ok: false, reason: 'pending' });
    mockPP.mockRejectedValueOnce({ userCancelled: true, code: '1' });
    expect(await buyPackage(pkg, { userId: 'A' })).toMatchObject({ ok: false, cancelled: true });
  });
  it('iOS: schon genutzte Probezeit wird nicht versprochen', async () => {
    const { INTRO_ELIGIBILITY_STATUS: I } = jest.requireActual('@revenuecat/purchases-typescript-internal');
    const check = jest.fn();
    (Purchases as unknown as Record<string, unknown>).checkTrialOrIntroductoryPriceEligibility = check;
    const p = { ...pkg, raw: { product: { introPrice: { price: 0, periodUnit: 'DAY', periodNumberOfUnits: 3 } } } };
    const on = (status: number) => check.mockResolvedValueOnce({ [pkg.productId]: { status } });
    on(I.INTRO_ELIGIBILITY_STATUS_INELIGIBLE); expect(await trialDaysForPackage(p)).toBeNull();
    on(I.INTRO_ELIGIBILITY_STATUS_NO_INTRO_OFFER_EXISTS); expect(await trialDaysForPackage(p)).toBeNull();
    on(I.INTRO_ELIGIBILITY_STATUS_ELIGIBLE); expect(await trialDaysForPackage(p)).toBe(3);
    on(I.INTRO_ELIGIBILITY_STATUS_UNKNOWN); expect(await trialDaysForPackage(p)).toBeNull();
    check.mockRejectedValueOnce(new Error('x')); expect(await trialDaysForPackage(p)).toBeNull();
  });
});
