import { getPlanSubscription } from '@/services/subscriptionService';
import { getActiveEntitlements } from '@/services/entitlementService';
import { getMyClubStatus } from '@/features/subscription/clubPlan';
import { internalTesterStatusFromProfile } from '@/features/subscription/internalTester';
import { supabase } from '@/lib/supabase';
import {
  isTrainerPlan,
  isPremiumPlan,
  isTrialLapsed,
  resolveEffectiveCapabilities,
} from '@/features/subscription/plans';

// Vereinheitlichte Zugriffsauskunft: Apple/Google-Abo, manuelles/Lifetime-
// Entitlement, interner Tester ODER Verein Plus (gleiche Regeln wie
// services/capabilityService.ts). Quelle für UI (Lifetime-Badge, Kauf-Buttons ausblenden).
export interface UserAccess {
  hasActiveAccess:  boolean;
  hasTrainerAccess: boolean;
  source:  'apple' | 'google' | 'manual' | 'founder' | 'admin' | 'tester' | 'club' | 'none';
  planType: string | null;
  isLifetime: boolean;
  expiresAt: string | null;
}

const STATUS_ACTIVE = ['active', 'trialing'];

/** Store aus der Abo-Zeile. Unbekannte oder fehlende Werte werden nie geraten. */
export function storeSource(sub: { store?: string | null; provider?: string | null } | null | undefined): 'apple' | 'google' | 'none' {
  for (const value of [sub?.store, sub?.provider]) {
    if (value === 'app_store' || value === 'apple') return 'apple';
    if (value === 'play_store' || value === 'google') return 'google';
  }
  return 'none';
}

export async function getUserAccess(userId: string): Promise<UserAccess> {
  const [sub, ent, { data: testerRow }, club] = await Promise.all([
    getPlanSubscription(userId),
    getActiveEntitlements(userId),
    supabase.from('profiles').select('is_internal_tester, tester_level').eq('id', userId).maybeSingle(),
    getMyClubStatus(),
  ]);
  const isTester = internalTesterStatusFromProfile(testerRow).isInternalTester;

  // 1) Aktives Store-Abo (Apple/Google). Abgelaufener Trial zählt NICHT als aktiv.
  const subActive  = !!sub?.plan && !!sub.status && STATUS_ACTIVE.includes(sub.status) && !isTrialLapsed(sub);
  const subPro     = subActive && isPremiumPlan(sub!.plan);
  const subTrainer = subActive && isTrainerPlan(sub!.plan);

  const effective = resolveEffectiveCapabilities({
    subscription: sub,
    entitlements: ent,
  });
  const entPro     = effective.hasLifetimeAccess || effective.hasActiveLifetimeAccess;
  const entTrainer = effective.hasLifetimeAccess;

  // Verein Plus gibt Active. Ein gewöhnlicher Vereinsplatz (clubRights) gibt bewusst keines.
  const hasActiveAccess  = subPro || entPro || isTester || club.clubPlus;
  const hasTrainerAccess = subTrainer || entTrainer || isTester;

  // Quelle/Plan: Entitlement hat Vorrang in der Anzeige (es ist der „besondere"
  // Zugang); sonst das Store-Abo.
  let source: UserAccess['source'] = 'none';
  let planType: string | null = null;
  let isLifetime = false;
  let expiresAt: string | null = null;

  if (effective.hasLifetimeAccess) {
    source = 'admin';
    planType = 'lifetime';
    isLifetime = true;
    expiresAt = ent.find((item) => item.entitlement === 'lifetime')?.expiresAt ?? null;
  } else if (effective.hasActiveLifetimeAccess) {
    source = 'admin';
    planType = 'active_lifetime';
    isLifetime = true;
  } else if (subActive) {
    // NEWBIE ist gratis: Die Zeile trägt auch auf Android 'app_store', ist aber kein Store-Abo.
    source = subPro || subTrainer ? storeSource(sub) : 'none';
    planType = sub!.plan;
    expiresAt = sub!.current_period_ends_at ?? null;
  }

  // Kein eigenes Abo und keine Freischaltung: Herkunft des Zugangs nennen. planType bleibt der
  // eigene Plan, damit Anzeige und Kaufwege unverändert bleiben.
  if (source === 'none' && !subPro) {
    if (isTester) source = 'tester';
    else if (club.clubPlus) source = 'club';
  }

  return { hasActiveAccess, hasTrainerAccess, source, planType, isLifetime, expiresAt };
}
