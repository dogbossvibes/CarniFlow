import React from 'react';
import TestRenderer,{act} from 'react-test-renderer';
import {Alert,Platform} from 'react-native';
import PremiumScreen from '../premium';
// Active-Jahresabo (Entscheid 08.12.2026): Laufzeitwahl auf der Active-Karte.
const mockBuy=jest.fn(),mockActivate=jest.fn(),mockStore=jest.fn(),mockGetOld=jest.fn(),mockGetUser=jest.fn(),mockTrialDays=jest.fn();
let mockUid='A',mockCurrent=true,mockLifetime=false,mockFullLifetime=false;
let mockSub:Record<string,unknown>;
jest.mock('@/lib/supabase',()=>({supabase:{auth:{getUser:()=>mockGetUser()}}}));
jest.mock('@/hooks/useSession',()=>({useSession:()=>({session:{user:{id:mockUid}}})}));
jest.mock('@/hooks/useAccess',()=>({useAccess:()=>({access:{isLifetime:mockLifetime||mockFullLifetime,planType:mockLifetime?'active_lifetime':null,hasActiveAccess:mockLifetime||mockFullLifetime,hasTrainerAccess:mockFullLifetime}})}));
jest.mock('@/hooks/useInternalTester',()=>({useInternalTester:()=>({isInternalTester:false})}));
jest.mock('@/lib/queryClient',()=>({queryClient:{invalidateQueries:jest.fn().mockResolvedValue(undefined)}}));
jest.mock('@/lib/haptics',()=>({haptic:{success:jest.fn(),warning:jest.fn(),error:jest.fn(),selection:jest.fn()}}));
jest.mock('@/i18n',()=>({useT:()=>({t:(key:string,vars?:{plan?:string})=>vars?.plan?key+':'+vars.plan:key})}));
const mockReplace=jest.fn();
jest.mock('expo-router',()=>({useRouter:()=>({back:jest.fn(),replace:mockReplace})}));
jest.mock('@expo/vector-icons',()=>({Ionicons:()=>null}));
jest.mock('expo-linear-gradient',()=>({LinearGradient:({children}:{children:React.ReactNode})=>children}));
function mockPurchaseButton({children,...props}:{children:React.ReactNode}){return React.createElement('purchase-button',props,children)}
jest.mock('@/components/ui/AnimatedPressable',()=>({AnimatedPressable:mockPurchaseButton}));
jest.mock('@/features/club-hub/ClubPlansCard',()=>({ClubPlansCard:()=>null}));
jest.mock('@/lib/purchases',()=>({trialDaysForPackage:()=>mockTrialDays(),getPackages:async()=>[{productId:'anyvo_active_monthly_10',id:'$rc_monthly',priceString:'CHF 5.00',raw:{product:{price:5}}},{productId:'anyvo_active_yearly',id:'$rc_annual',priceString:'CHF 55.00',raw:{product:{price:55}}},{productId:'anyvo_trainer_monthly_30.00',id:'trainer',priceString:'Store price',raw:{}}],canonicalStoreProduct:(id:string)=>({'anyvo_active_monthly_10:anyvo-active-monthly-400':'anyvo_active_monthly_10','anyvo_active_monthly_10:yearly':'anyvo_active_yearly'} as Record<string,string>)[id]??id,purchasesReady:()=>true,onStoreSubscriptionUpdate:()=>()=>{},ensurePurchasesConfigured:async()=>true,getCurrentStoreSubscription:()=>mockStore(),isPurchaseAccountCurrent:()=>mockCurrent,hasStorePackageForProduct:()=>true,getActiveStoreProductId:()=>mockGetOld(),buyPackage:(...args:unknown[])=>mockBuy(...args),restorePurchases:jest.fn(),restorePlanFromResult:jest.fn()}));
jest.mock('@/services/subscriptionService',()=>({getPlanSubscription:async()=>mockSub,getFounderSlots:async()=>({used:11,remaining:0}),activatePlan:(...args:unknown[])=>mockActivate(...args),claimFounderSlot:jest.fn(),cancelTrial:jest.fn()}));
let tree:ReturnType<typeof TestRenderer.create>,alertSpy:jest.SpyInstance;
const none=()=>({ok:true,plan:null,tier:null,expiration:null});
beforeEach(()=>{mockTrialDays.mockReset().mockResolvedValue(null);mockUid='A';mockCurrent=true;mockLifetime=false;mockFullLifetime=false;mockSub={plan:'active',status:'expired',current_period_ends_at:'2020-01-01',trial_ends_at:null,cancel_at_period_end:false};mockGetUser.mockReset().mockImplementation(async()=>({data:{user:{id:mockUid}}}));mockStore.mockReset().mockResolvedValue(none());mockBuy.mockReset().mockResolvedValue({ok:true,plan:'active',expiration:'2099-01-01'});mockActivate.mockReset().mockResolvedValue({error:null});mockGetOld.mockReset().mockResolvedValue(null);mockReplace.mockReset();alertSpy=jest.spyOn(Alert,'alert').mockImplementation(()=>{});});
afterEach(()=>{act(()=>tree?.unmount());alertSpy.mockRestore()});
async function mount(){await act(async()=>{tree=TestRenderer.create(<PremiumScreen/>)});}
function button(plan:string){return tree.root.findAll(n=>n.props.accessibilityLabel==='premium.choosePlan:'+plan)[0]}

function byLabel(label:string){return tree.root.findAll(n=>n.props.accessibilityLabel===label)[0]}
function radios(){const seen=new Set<unknown>();return tree.root.findAll(n=>n.props.accessibilityRole==='radio'&&typeof n.props.onPress==='function').filter(n=>{if(seen.has(n.props.onPress))return false;seen.add(n.props.onPress);return true;})}
function texts(){return tree.root.findAll(n=>typeof n.props.children==='string').map(n=>n.props.children as string)}
const setOS=(os:string)=>Object.defineProperty(Platform,'OS',{value:os,configurable:true});

describe('Active monatlich / jährlich auf der Abo-Seite', () => {
  for(const os of ['ios','android'])test(`${os}: Jährlich ist vorausgewählt und kauft das Jahresprodukt`,async()=>{
    setOS(os);await mount();
    expect(texts()).toContain('premium.oneMonthFree');
    expect(texts()).toContain('premium.yearlyRenewNotice');
    await act(async()=>byLabel('premium.choosePlanYearly:Active').props.onPress());
    expect(mockBuy).toHaveBeenCalledTimes(1);
    expect(mockBuy.mock.calls[0][0].productId).toBe('anyvo_active_yearly');
    expect(mockBuy.mock.calls[0][1]).toEqual({userId:'A',oldProductIdentifier:null});
    expect(mockActivate.mock.calls[0][0].providerProductId).toBe('anyvo_active_yearly');
    // Danach die Seite «Was du jetzt tun kannst» mit Laufzeit «jährlich».
    expect(mockReplace).toHaveBeenCalledWith({pathname:'/abo-freigeschaltet',params:expect.objectContaining({kind:'active',period:'yearly'})});
  });
  test('Monatlich gewählt → Monatsprodukt wie bisher',async()=>{
    setOS('ios');await mount();
    expect(radios()).toHaveLength(2);
    await act(async()=>radios()[0].props.onPress());
    await act(async()=>byLabel('premium.choosePlan:Active').props.onPress());
    expect(mockBuy.mock.calls[0][0].productId).toBe('anyvo_active_monthly_10');
  });
  test('Android: Monatszahler:in wechselt auf jährlich mit altem Store-Produkt',async()=>{
    setOS('android');mockStore.mockResolvedValue({ok:true,plan:'active'});mockGetOld.mockResolvedValue('anyvo_active_monthly_10:anyvo-active-monthly-400');
    await mount();
    expect(texts()).toContain('premium.current');
    await act(async()=>byLabel('premium.switchToYearly').props.onPress());
    expect(mockBuy).toHaveBeenCalledTimes(1);
    expect(mockBuy.mock.calls[0][0].productId).toBe('anyvo_active_yearly');
    expect(mockBuy.mock.calls[0][1]).toEqual({userId:'A',oldProductIdentifier:'anyvo_active_monthly_10:anyvo-active-monthly-400'});
  });
  test('Android: jährlich → monatlich nur über den Store',async()=>{
    setOS('android');mockStore.mockResolvedValue({ok:true,plan:'active'});mockGetOld.mockResolvedValue('anyvo_active_monthly_10:yearly');
    await mount();
    expect(byLabel('premium.switchToYearly')).toBeUndefined();
    await act(async()=>radios()[0].props.onPress());
    expect(byLabel('premium.switchToMonthly')).toBeUndefined();
    expect(texts()).toContain('membership.switchViaStore');
    expect(mockBuy).not.toHaveBeenCalled();
  });
  test('iOS: Jahreszahler:in sieht Aktuell und keinen Kauf',async()=>{
    setOS('ios');mockStore.mockResolvedValue({ok:true,plan:'active'});mockGetOld.mockResolvedValue('anyvo_active_yearly');
    await mount();
    expect(byLabel('premium.choosePlanYearly:Active')).toBeUndefined();
    expect(byLabel('premium.switchToYearly')).toBeUndefined();
    expect(texts()).toContain('premium.current');
  });
  test('Active-Zahler:in mit unbekannter Laufzeit: keine Laufzeitwahl, kein Kauf',async()=>{
    setOS('ios');mockStore.mockResolvedValue({ok:true,plan:'active'});mockGetOld.mockResolvedValue(null);
    await mount();
    expect(radios()).toHaveLength(0);
    expect(mockBuy).not.toHaveBeenCalled();
  });
});

describe('Probezeit beim Monatsabo',()=>{
  beforeEach(()=>{setOS('ios');mockTrialDays.mockResolvedValue(3);});
  const pickMonthly=async()=>act(async()=>radios()[0].props.onPress());
  test('vom Store bestätigt: Hinweis bei Monatlich, Taste und Preis danach',async()=>{
    await mount();expect(texts()).toContain('premium.daysFree');
    // Jährlich ist vorausgewählt und hat keine Probezeit: keine Gratis-Taste.
    expect(byLabel('premium.tryFreeDays')).toBeUndefined();expect(texts()).not.toContain('premium.trialThenMonthly');
    await pickMonthly();expect(texts()).toContain('premium.trialThenMonthly');
    await act(async()=>byLabel('premium.tryFreeDays').props.onPress());
    expect(mockBuy.mock.calls[0][0].productId).toBe('anyvo_active_monthly_10');
  });
  test('Store bestätigt keine Probezeit: kein Versprechen',async()=>{
    mockTrialDays.mockResolvedValue(null);await mount();await pickMonthly();
    expect(texts()).not.toContain('premium.daysFree');expect(byLabel('premium.tryFreeDays')).toBeUndefined();expect(byLabel('premium.choosePlan:Active')).toBeDefined();
  });
  test('laufendes Active: keine Probezeit',async()=>{
    mockStore.mockResolvedValue({ok:true,plan:'active'});mockGetOld.mockResolvedValue('anyvo_active_monthly_10');
    await mount();expect(texts()).not.toContain('premium.daysFree');
  });
  test('laufender Trainer: keine Probezeit',async()=>{
    mockStore.mockResolvedValue({ok:true,plan:'trainer'});await mount();expect(texts()).not.toContain('premium.daysFree');
  });
});
