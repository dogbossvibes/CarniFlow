// Seite «Was du jetzt tun kannst» nach einer Freischaltung (Mockup freigegeben 10.12.2026,
// Projektordner abos/mockup-nach-kauf). Rein und testbar: aus den Routen-Parametern wird
// beschrieben, was die Seite zeigt. Die Seite schaltet nichts frei und liest keine Rechte;
// sie erklärt nur, was der bereits bestätigte Kauf bzw. Beitritt bedeutet.

import type { UnlockedKey } from './i18n';

export type UnlockedKind = 'active' | 'trainer' | 'club' | 'member';
export type UnlockedPeriod = 'monthly' | 'yearly';

export interface UnlockedParams {
  kind: UnlockedKind;
  period: UnlockedPeriod | null;
  price: string | null;
  untilMs: number | null;
  plus: boolean;
  seats: number | null;
  groupId: string | null;
  title: string | null;
}

export type FeatureKey = 'featDogs' | 'featTrails' | 'featOffline' | 'featHealth' | 'featGroups'
  | 'featClients' | 'featTrainerCode' | 'featSurveys' | 'featDashboard';

export type ActionKey = 'actDog' | 'actOffline' | 'actGroup' | 'actClients' | 'actPlan'
  | 'actInvite' | 'actTrainingDay' | 'actComputer';

export interface UnlockedAction {
  key: ActionKey;
  /** Route in der App; null bei «Am Computer planen» (öffnet die Website). */
  route: { pathname: string; params?: Record<string, string> } | null;
}

export interface UnlockedView {
  kind: UnlockedKind;
  /** Kasten «Active ist mit dabei» (Trainer, Verein Plus, Mitglied). */
  activeIncluded: boolean;
  /** Hinweis «eigenes Active läuft weiter», nur wenn zutreffend (Verein Plus, Mitglied). */
  canWarnOwnActive: boolean;
  features: FeatureKey[];
  actions: UnlockedAction[];
  done: { pathname: string; params?: Record<string, string> } | null;
}

const one = (v: unknown): string | null => {
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === 'string' && s.trim() ? s.trim() : null;
};

/** Routen-Parameter robust lesen; Unbekanntes fällt auf «active» ohne Zusatzangaben zurück. */
export function parseUnlockedParams(raw: Record<string, unknown>): UnlockedParams {
  const k = one(raw.kind);
  const kind: UnlockedKind = k === 'trainer' || k === 'club' || k === 'member' ? k : 'active';
  const p = one(raw.period);
  const until = Number(one(raw.until));
  const seats = Number(one(raw.seats));
  return {
    kind,
    period: p === 'monthly' || p === 'yearly' ? p : null,
    price: one(raw.price),
    untilMs: Number.isFinite(until) && until > 0 ? until : null,
    plus: kind === 'member' || one(raw.plus) === '1',
    seats: Number.isInteger(seats) && seats > 0 ? seats : null,
    groupId: one(raw.group),
    title: one(raw.title),
  };
}

const ACTIVE_FEATURES: FeatureKey[] = ['featDogs', 'featTrails', 'featOffline', 'featHealth', 'featGroups'];

export function unlockedView(p: UnlockedParams): UnlockedView {
  const group = p.groupId ? { pathname: '/groups/[id]', params: { id: p.groupId } } : null;
  const groupFocus = (focus: string) => p.groupId ? { pathname: '/groups/[id]', params: { id: p.groupId, focus } } : null;
  switch (p.kind) {
    case 'trainer':
      return {
        kind: 'trainer', activeIncluded: true, canWarnOwnActive: false,
        features: ['featClients', 'featTrainerCode', 'featSurveys', 'featDashboard'],
        actions: [
          { key: 'actClients', route: { pathname: '/(tabs)/clients' } },
          { key: 'actPlan', route: { pathname: '/trainer/plan-neu' } },
        ],
        done: { pathname: '/trainer/dashboard' },
      };
    case 'club': {
      const actions: UnlockedAction[] = [];
      const invite = groupFocus('invite');
      if (invite) actions.push({ key: 'actInvite', route: invite });
      const plans = groupFocus('plans');
      if (plans) actions.push({ key: 'actTrainingDay', route: plans });
      actions.push({ key: 'actComputer', route: null });
      return {
        kind: 'club', activeIncluded: p.plus, canWarnOwnActive: p.plus,
        features: [],
        actions,
        done: { pathname: '/club-hub' },
      };
    }
    case 'member':
      return {
        kind: 'member', activeIncluded: true, canWarnOwnActive: true,
        features: ['featDogs', 'featTrails', 'featOffline'],
        actions: [],
        done: group,
      };
    default:
      return {
        kind: 'active', activeIncluded: false, canWarnOwnActive: false,
        features: ACTIVE_FEATURES,
        actions: [
          { key: 'actDog', route: { pathname: '/add-dog' } },
          { key: 'actOffline', route: { pathname: '/offline-maps' } },
          { key: 'actGroup', route: { pathname: '/groups' } },
        ],
        done: null,
      };
  }
}

/** Mitglied-Willkommen nur einmal pro Gruppe und Konto (nur auf dem Gerät gemerkt). */
export const memberWelcomeKey = (userId: string, groupId: string) => `anyvo.clubPlusWelcome.v1:${userId}:${groupId}`;

/** Rein, testbar: Willkommensseite für ein Mitglied mit Active über Verein Plus (nicht für die Leitung). */
export function shouldOfferMemberWelcome(club: { tier: string; mySeat: boolean; seatLimit?: number } | null, manages: boolean): boolean {
  return !!club && club.tier === 'club_plus' && club.mySeat && !manages && club.seatLimit === undefined;
}

/** Rein, testbar: Titel und Unterzeile. */
export function headline(p: UnlockedParams, t: (k: UnlockedKey, v?: Record<string, string | number>) => string, date: (ms: number) => string) {
  let title: string;
  if (p.kind === 'trainer') title = t('titleTrainer');
  else if (p.kind === 'club') title = p.plus ? (p.seats ? t('titleClubPlus', { n: p.seats }) : t('titleClubPlusNoSeats')) : t('titleClub');
  else if (p.kind === 'member') title = p.title ? t('titleMember', { name: p.title }) : t('titleMemberNoName');
  else title = t('titleActive');
  if (p.kind === 'member') return { title, sub: t('subMember') };
  const parts: string[] = [];
  if (p.kind === 'club' && p.title) parts.push(`«${p.title}»`);
  if (p.period) parts.push(t(p.period));
  if (p.price) parts.push(p.price);
  if (p.untilMs) parts.push(t('renews', { date: date(p.untilMs) }));
  return { title, sub: parts.join(' · ') };
}

/** Ausschnitt eines Stack-Zustands (React Navigation), nur was die Seite zum Zurückfinden braucht. */
export interface StackRouteLike { name: string; params?: object }

/**
 * Rein, testbar: Liegt das Ziel schon unter dieser Seite im Stack? Dann führen die Knöpfe dorthin
 * zurück (router.dismissTo), statt es ein zweites Mal zu öffnen; «Zurück» landet sonst auf derselben
 * Seite. Verglichen wird wie router.dismissTo: die letzte Route gleichen Namens unter der aktuellen,
 * bei dynamischen Routen ([id]) zusätzlich derselbe Parameter. Verschachtelte Navigatoren
 * (z. B. /trainer/…, /(tabs)/…) zählen über ihr erstes Segment.
 */
export function targetBelowInStack(
  state: { index: number; routes: StackRouteLike[] } | null | undefined,
  target: { pathname: string; params?: Record<string, string> },
): boolean {
  if (!state || !Array.isArray(state.routes)) return false;
  const full = target.pathname.replace(/^\//, '');
  const first = full.split('/')[0];
  const below = state.routes.slice(0, Math.max(0, state.index));
  for (let i = below.length - 1; i >= 0; i--) {
    const route = below[i];
    if (route.name === full) {
      const dynamic = [...full.matchAll(/\[([^\]]+)\]/g)].map(m => m[1]);
      const params = (route.params ?? {}) as Record<string, unknown>;
      return dynamic.every(key => params[key] === target.params?.[key]);
    }
    if (route.name === first && first !== full) return !full.includes('[');
  }
  return false;
}
