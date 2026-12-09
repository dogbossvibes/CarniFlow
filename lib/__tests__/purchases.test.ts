import {
  fromCustomerInfo,
  restorePlanFromResult,
  getManagementURL,
  getActiveStoreProductId,
  personalStoreProductId,
  hasUnknownPersonalStoreAccess,
  buildAndroidChangeInfo,
  ANDROID_UPGRADE_REPLACEMENT_MODE,
  type EntitlementResult,
} from '@/lib/purchases';

const info = (ids: string[], activeProducts: string[] = [], purchasedProducts = activeProducts) => ({
  entitlements: {
    active: Object.fromEntries(ids.map(id => [id, { expirationDate: `${id}-expires` }])),
  },
  activeSubscriptions: activeProducts,
  allPurchasedProductIdentifiers: purchasedProducts,
});

describe('RevenueCat restore mapping', () => {
  it('mappt pro auf active', () => {
    expect(fromCustomerInfo(info(['pro'])).plan).toBe('active');
  });

  it('mappt trainer auf trainer', () => {
    expect(fromCustomerInfo(info(['trainer'])).plan).toBe('trainer');
  });

  it('mappt Active-Produkt-ID auf active', () => {
    expect(fromCustomerInfo(info([], ['anyvo_active_monthly_10'])).plan).toBe('active');
  });

  it('mappt Founder-Produkt-ID auf founder_active', () => {
    expect(fromCustomerInfo(info([], ['anyvo_founder_active_monthly_8.00'])).plan).toBe('founder_active');
  });

  it('mappt Trainer-Produkt-ID auf trainer', () => {
    expect(fromCustomerInfo(info([], ['anyvo_trainer_monthly_30.00'])).plan).toBe('trainer');
  });

  it('historische Product-IDs allein sind kein laufendes wiederherstellbares Abo', () => {
    expect(fromCustomerInfo({
      entitlements: { active: {} },
      activeSubscriptions: [],
      allPurchasedProductIdentifiers: ['anyvo_founder_active_monthly_8.00'],
    }).plan).toBeNull();
  });

  it('Trainer gewinnt bei mehreren Entitlements', () => {
    expect(fromCustomerInfo(info(['active', 'trainer', 'founder_active'])).plan).toBe('trainer');
  });

  it('aktive Entitlements gewinnen vor historischen gekauften Product-IDs', () => {
    expect(fromCustomerInfo(info(['active'], [], ['anyvo_trainer_monthly_30.00'])).plan).toBe('active');
    expect(fromCustomerInfo(info(['founder_active'], [], ['anyvo_trainer_monthly_30.00'])).plan).toBe('founder_active');
  });

  it('activeSubscriptions gewinnen vor historischen gekauften Product-IDs', () => {
    expect(fromCustomerInfo(info([], ['anyvo_active_monthly_10'], ['anyvo_trainer_monthly_30.00'])).plan).toBe('active');
    expect(fromCustomerInfo(info([], ['anyvo_founder_active_monthly_8.00'], ['anyvo_trainer_monthly_30.00'])).plan).toBe('founder_active');
  });

  it('Founder gewinnt vor Active', () => {
    expect(fromCustomerInfo(info(['active', 'founder'])).plan).toBe('founder_active');
  });

  it('ignoriert unbekannte Identifier', () => {
    expect(fromCustomerInfo(info(['unknown_entitlement'], ['unknown_product'])).plan).toBeNull();
  });

  it('gibt NEWBIE-ID niemals Premium', () => {
    expect(fromCustomerInfo(info(['newbie'], ['anyvo_newbie_monthly_0'])).plan).toBeNull();
  });

  it('liefert Restore-Plan fuer activatePlan direkt aus CustomerInfo-Mapping', () => {
    const result = fromCustomerInfo(info(['anyvo_founder_active_monthly_8.00']));
    expect(restorePlanFromResult(result, null)).toBe('founder_active');
  });

  it('behält Legacy-Fallback fuer alte pro/trainer Results', () => {
    const legacyPro: EntitlementResult = { ok: true, tier: 'pro', plan: null, expiration: null };
    const legacyTrainer: EntitlementResult = { ok: true, tier: 'trainer', plan: null, expiration: null };
    expect(restorePlanFromResult(legacyPro, 'founder_active')).toBe('founder_active');
    expect(restorePlanFromResult(legacyPro, null)).toBe('active');
    expect(restorePlanFromResult(legacyTrainer, null)).toBe('trainer');
  });
});

describe('getManagementURL', () => {
  it('liefert null, wenn IAP nicht bereit/konfiguriert ist (kein Crash)', async () => {
    // In der Testumgebung ist react-native-purchases nicht konfiguriert →
    // purchasesReady() ist false → sicherer null-Rückgabewert (Store-Fallback).
    await expect(getManagementURL()).resolves.toBeNull();
  });
});

describe('buildAndroidChangeInfo — Android Product-Change', () => {
  it('Android + alter Produkt-Identifier → Change-Info mit Upgrade-Modus', () => {
    expect(buildAndroidChangeInfo('android', 'anyvo_active_monthly_10')).toEqual({
      oldProductIdentifier: 'anyvo_active_monthly_10',
      replacementMode: ANDROID_UPGRADE_REPLACEMENT_MODE,
    });
    expect(ANDROID_UPGRADE_REPLACEMENT_MODE).toBe('WITH_TIME_PRORATION');
  });

  it('iOS → immer null (StoreKit regelt Wechsel über Subscription-Group)', () => {
    expect(buildAndroidChangeInfo('ios', 'anyvo_active_monthly_10')).toBeNull();
  });

  it('Android ohne alten Identifier (Neukauf/Newbie) → null', () => {
    expect(buildAndroidChangeInfo('android', null)).toBeNull();
    expect(buildAndroidChangeInfo('android', undefined)).toBeNull();
    expect(buildAndroidChangeInfo('android', '')).toBeNull();
  });
});

describe('getActiveStoreProductId', () => {
  it('liefert null, wenn IAP nicht bereit ist (kein Crash)', async () => {
    await expect(getActiveStoreProductId('A')).resolves.toBeNull();
  });
});

describe('exact verified Google base plans',()=>{
  test.each([['anyvo_active_monthly_10:anyvo-active-monthly-400','active'],['anyvo_trainer_monthly_30.00:anyvo-trainer-monthly-3000','trainer']])('active Store identifier %s resolves %s',(product,plan)=>expect(fromCustomerInfo(info([],[product])).plan).toBe(plan));
  test('unknown base plan does not become a recognized purchase',()=>expect(fromCustomerInfo(info([],['anyvo_active_monthly_10:unknown-base-plan'])).plan).toBeNull());
});

describe('Vereins-Abo (Spec 6, B1) im persönlichen Kaufpfad', () => {
  it('Android-Wechsel nimmt nie ein Vereinsprodukt als altes Produkt', () => {
    expect(personalStoreProductId(['anyvo_club_6:monthly'])).toBeNull();
    expect(personalStoreProductId(['anyvo_club_6:monthly', 'anyvo_active_monthly_10:anyvo-active-monthly-400'])).toBe('anyvo_active_monthly_10:anyvo-active-monthly-400');
    expect(personalStoreProductId(['anyvo_clubplus_60_yearly', 'anyvo_trainer_monthly_30.00'])).toBe('anyvo_trainer_monthly_30.00');
    expect(personalStoreProductId(['anyvo_active_monthly_10'])).toBe('anyvo_active_monthly_10');
    expect(personalStoreProductId(undefined)).toBeNull();
  });
  it('ein reines Vereins-Abo ist «kein persönliches Abo», nicht «unklar»', () => {
    const clubOnly = { activeSubscriptions: ['anyvo_club_12_yearly'], entitlements: { active: { club: { productIdentifier: 'anyvo_club_12_yearly' } } } };
    expect(fromCustomerInfo(clubOnly).plan).toBeNull();
    expect(hasUnknownPersonalStoreAccess(clubOnly)).toBe(false);
  });
  it('ein unbekanntes persönliches Abo bleibt «unklar»', () => {
    expect(hasUnknownPersonalStoreAccess({ activeSubscriptions: ['anyvo_unknown'], entitlements: { active: {} } })).toBe(true);
    expect(hasUnknownPersonalStoreAccess({ activeSubscriptions: [], entitlements: { active: { odd: { productIdentifier: 'x' } } } })).toBe(true);
  });
  it('Active + Verein → Plan bleibt Active', () => {
    expect(fromCustomerInfo(info(['pro', 'club'], ['anyvo_active_monthly_10', 'anyvo_club_6_monthly'])).plan).toBe('active');
  });
});

describe('Vereins-Abo (Spec 6, B3) Kaufhilfen', () => {
  const { clubPackagesFromOfferings, activeClubProductId, buildClubAndroidChange } = jest.requireActual('@/lib/purchases') as typeof import('@/lib/purchases');
  const pkg = (id: string, product: string, price = 'CHF 15.00') => ({ identifier: id, product: { identifier: product, priceString: price } });
  it('liest nur das Offering «verein» und nur bekannte Vereinsprodukte', () => {
    const offerings = {
      current: { availablePackages: [pkg('$rc_monthly', 'anyvo_active_monthly_10')] },
      all: { verein: { availablePackages: [pkg('clubplus_15_monthly', 'anyvo_clubplus_15_monthly'), pkg('club_6_yearly', 'anyvo_club_6:yearly'),
        pkg('club_6_monthly', 'anyvo_club_6_monthly'), pkg('odd', 'anyvo_active_monthly_10')] } },
    };
    const list = clubPackagesFromOfferings(offerings);
    expect(list.map(p => p.id)).toEqual(['club_6_monthly', 'club_6_yearly', 'clubplus_15_monthly']);
    expect(list[1]).toMatchObject({ tier: 'club', seats: 6, period: 'yearly', productId: 'anyvo_club_6:yearly' });
    expect(clubPackagesFromOfferings({ current: offerings.current })).toEqual([]);
  });
  it('findet das laufende Vereinsprodukt neben persönlichen Abos', () => {
    expect(activeClubProductId(['anyvo_active_monthly_10', 'anyvo_club_12:monthly'])).toBe('anyvo_club_12:monthly');
    expect(activeClubProductId(['anyvo_active_monthly_10'])).toBeNull();
  });
  it('Android-Wechsel nur zwischen Vereinsprodukten: höher sofort, tiefer später', () => {
    expect(buildClubAndroidChange('android', 'anyvo_club_6:monthly', { productId: 'anyvo_club_12:monthly', tier: 'club', seats: 12 }))
      .toEqual({ oldProductIdentifier: 'anyvo_club_6:monthly', replacementMode: 'WITH_TIME_PRORATION' });
    expect(buildClubAndroidChange('android', 'anyvo_clubplus_15:monthly', { productId: 'anyvo_club_20:monthly', tier: 'club', seats: 20 }))
      .toEqual({ oldProductIdentifier: 'anyvo_clubplus_15:monthly', replacementMode: 'DEFERRED' });
    expect(buildClubAndroidChange('android', 'anyvo_active_monthly_10', { productId: 'anyvo_club_6:monthly', tier: 'club', seats: 6 })).toBeNull();
    expect(buildClubAndroidChange('ios', 'anyvo_club_6_monthly', { productId: 'anyvo_club_12_monthly', tier: 'club', seats: 12 })).toBeNull();
    expect(buildClubAndroidChange('android', null, { productId: 'anyvo_club_6:monthly', tier: 'club', seats: 6 })).toBeNull();
  });
});
