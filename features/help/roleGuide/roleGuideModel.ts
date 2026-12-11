// Anleitungen nach Rolle im Hilfe-Center (Mockup betreuung-trainer-ablauf/ordnung.png,
// Muster «Anleitung für Vereine»). Reine Daten: welche Schritte es gibt und wohin
// ein Knopf führt. Nichts wird geladen oder gespeichert.

export type RoleGuideTopic = 'care' | 'trainer';
export type RoleGuideAudience = 'a' | 'b';

/** Ziel eines Schritt-Knopfs. 'trainerStart' hängt davon ab, ob das Konto schon Trainer:in ist. */
export type RoleGuideTarget = '/(tabs)/dogs' | '/shared-dogs' | '/trainer' | '/plaene' | '/(tabs)/clients' | 'trainerStart';

export interface RoleGuideStep {
  id: string;
  target: RoleGuideTarget | null;
}

/** care: a = «Ich gebe ab», b = «Ich betreue». trainer: a = Trainer:in, b = Kund:in. */
export const ROLE_GUIDE_STEPS: Record<RoleGuideTopic, Record<RoleGuideAudience, readonly RoleGuideStep[]>> = {
  care: {
    a: [
      { id: 'give_open', target: '/(tabs)/dogs' },
      { id: 'give_prep', target: null },
      { id: 'give_invite', target: null },
      { id: 'give_period', target: null },
    ],
    b: [
      { id: 'take_link', target: null },
      { id: 'take_notify', target: null },
      { id: 'take_see', target: '/shared-dogs' },
      { id: 'take_write', target: '/shared-dogs' },
    ],
  },
  trainer: {
    a: [
      { id: 'coach_start', target: 'trainerStart' },
      { id: 'coach_share', target: null },
      { id: 'coach_accept', target: '/(tabs)/clients' },
      { id: 'coach_plans', target: null },
    ],
    b: [
      { id: 'client_code', target: '/trainer' },
      { id: 'client_rights', target: null },
      { id: 'client_plans', target: '/plaene' },
      { id: 'client_end', target: '/trainer' },
    ],
  },
};

export function isRoleGuideTopic(v: unknown): v is RoleGuideTopic {
  return v === 'care' || v === 'trainer';
}

/** Wohin der Knopf führt. Wer noch nicht Trainer:in ist, landet bei «Trainer werden». */
export function resolveTarget(target: RoleGuideTarget, isTrainer: boolean): string {
  if (target === 'trainerStart') return isTrainer ? '/trainer-hub' : '/premium';
  return target;
}
