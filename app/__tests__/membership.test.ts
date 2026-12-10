import { readFileSync } from 'fs';
import { deCH } from '@/i18n/de-CH';

const membership = readFileSync('app/membership.tsx', 'utf8');
const profile = readFileSync('app/(tabs)/profile.tsx', 'utf8');

describe('Membership-Seite — Reuse & Guardrails', () => {
  it('verwendet bestehende Kauf-/Restore-/Quota-Logik (keine neue Abo-Architektur)', () => {
    expect(membership).toMatch(/from '@\/lib\/purchases'/);
    expect(membership).toMatch(/getPackages/);
    expect(membership).toMatch(/restorePurchases/);
    expect(membership).toMatch(/newbieQuotaStatus/);
    expect(membership).toMatch(/getPlanSubscription/);
  });
  it('Upgrade nutzt die bestehende Paywall /premium', () => {
    expect(membership).toMatch(/router\.push\('\/premium'\)/);
  });
  it('sicheres Back-Pattern (canGoBack + Fallback /(tabs)/profile)', () => {
    expect(membership).toMatch(/router\.canGoBack\(\)/);
    expect(membership).toMatch(/\/\(tabs\)\/profile/);
  });
  it('Lifetime nutzt eigene membership-Keys (Entscheid 10.12.2026), keine premium.lifetime-Texte', () => {
    expect(membership).not.toMatch(/["']Lifetime["']/);
    expect(membership).not.toMatch(/premium\.lifetime|lifetimeActive|lifetimeTrainerActive/);
    expect(membership).toMatch(/permanent:\s+'membership\.lifetime'/);
  });
  it('Lifetime hat Vorrang vor einem (alten) Store-Abo aus der DB, z. B. Founder Active', () => {
    const idxLifetime = membership.indexOf("hasLifetimeAccess ? 'permanent'");
    const idxDb = membership.indexOf("dbPlan === 'founder_active' || dbPlan === 'trainer') ? dbPlan");
    expect(idxLifetime).toBeGreaterThan(-1);
    expect(idxDb).toBeGreaterThan(idxLifetime);
  });
  it('DB-Plan zählt nur bei laufendem Store-Abo (active/trialing), wie getUserAccess', () => {
    expect(membership).toMatch(/hasRunningStoreSub = isPremiumPlan\(dbPlan\) && \(dbStatus === 'active' \|\| dbStatus === 'trialing'\)/);
    expect(membership).toMatch(/hasRunningStoreSub && \(dbPlan === 'active'/);
  });
  it('Lifetime: keine Vergleichskarten/Wechsel, „Abo verwalten" nur bei laufendem Store-Abo', () => {
    expect(membership).toMatch(/isLifetime \? \(\s*<View/);
    expect(membership).toMatch(/membership\.lifetimeNote/);
    expect(membership).toMatch(/isLifetime \? \(\s*hasRunningStoreSub \?/);
    expect(membership).toMatch(/!isLifetime && <Text style=\{s\.legal\}>/);
  });
  it('behandelt Newbie nicht als Kaufprodukt (kein anyvo_newbie_monthly_0)', () => {
    expect(membership).not.toMatch(/anyvo_newbie_monthly_0/);
  });
  it('Lifetime-Anzeige nur bei hasLifetimeAccess, NICHT allein bei isPro', () => {
    expect(membership).toMatch(/hasLifetimeAccess \? 'permanent'/);
    expect(membership).not.toMatch(/isPro \|\| hasLifetimeAccess/);
    expect(membership).not.toMatch(/isPro \? 'permanent'/);
  });
  it('Founder wird nicht mehr angeboten — Vergleichskarte nur für (Founder-)Bestand sichtbar, nie als Kaufziel', () => {
    expect(membership).toMatch(/show: visiblePlan === 'founder_active'/);
    expect(membership).not.toMatch(/show: founderAvailable/);
  });
  it('verwendet anyvologo + ANYVO-Tokens (C.*), keine Fremdfarben', () => {
    expect(membership).toMatch(/anyvologo\.png/);
    expect(membership).toMatch(/from '@\/constants\/colors'/);
  });
});

describe('Profil — Mitgliedschafts-Row', () => {
  it('navigiert zur Membership-Seite', () => {
    expect(profile).toMatch(/router\.push\('\/membership'\)/);
  });
  it('zeigt kein LIFETIME-Badge / keinen premium.lifetime-Text mehr', () => {
    expect(profile).not.toMatch(/'LIFETIME'/);
    expect(profile).not.toMatch(/premium\.lifetime/);
  });
  it('„Dauerhaft freigeschaltet" nur bei access.isLifetime, nicht bei isPro', () => {
    expect(profile).toMatch(/access\.isLifetime\s*\?\s*t\('membership\.permanentAccess'\)/);
    expect(profile).not.toMatch(/isPro\s*\?\s*t\('membership\.permanentAccess'\)/);
  });
});

describe('Membership i18n (de-CH)', () => {
  const keys = Object.keys(deCH).filter(k => k.startsWith('membership.'));
  it('enthält die geforderten Kern-Keys', () => {
    for (const k of [
      'membership.title', 'membership.subtitle', 'membership.currentPlan',
      'membership.free', 'membership.active', 'membership.founder', 'membership.trainer',
      'membership.usage', 'membership.trainingUsage', 'membership.dogUsage',
      'membership.benefits', 'membership.compare', 'membership.upgradeActive',
      'membership.manage', 'membership.restore', 'membership.permanentAccess',
      'membership.limitReached', 'membership.trackUsage', 'membership.newbie',
    ]) {
      expect(keys).toContain(k);
    }
  });
  it('„Lifetime" nur in den membership.lifetime*-Keys (Entscheid 10.12.2026)', () => {
    for (const k of keys.filter(key => !key.startsWith('membership.lifetime'))) {
      expect(String((deCH as Record<string, string>)[k]).toLowerCase()).not.toContain('lifetime');
    }
    for (const k of ['membership.lifetime', 'membership.lifetimeBadge', 'membership.lifetimeHint', 'membership.lifetimeNote']) {
      expect(keys).toContain(k);
    }
  });
  it('NEWBIE-Definition: allgemeine Gesundheit erlaubt, Läufigkeit als eigenes (Premium-)Feature', () => {
    expect(keys).toContain('membership.benefit.generalHealth');
    expect(keys).toContain('membership.benefit.heat');
    // getrennte Keys → Gesundheit ist NICHT mit Läufigkeit gekoppelt
    expect((deCH as Record<string, string>)['membership.benefit.generalHealth'])
      .not.toEqual((deCH as Record<string, string>)['membership.benefit.heat']);
  });
});
