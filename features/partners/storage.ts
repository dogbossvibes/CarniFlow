import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SportTipState } from './offers';

// Nur Anzeige-Merker auf diesem Gerät, pro Konto. Keine Kundendaten, nichts wird
// gesendet. Fehler beim Lesen gelten als «noch nie gesehen / Tipps an».

const k = (uid: string, name: string) => `anyvo_partner_${name}_v1:${uid}`;

export const partnerKeys = {
  homeSeen: (uid: string) => k(uid, 'home_seen'),
  tipsOff: (uid: string) => k(uid, 'tips_off'),
  sportTipDismissed: (uid: string) => k(uid, 'sport_tip_dismissed'),
  sportTipLastShown: (uid: string) => k(uid, 'sport_tip_last_shown'),
};

async function get(key: string): Promise<string | null> {
  try { return await AsyncStorage.getItem(key); } catch { return null; }
}
function set(key: string, value: string): Promise<void> {
  return AsyncStorage.setItem(key, value).catch(() => {});
}
function remove(key: string): Promise<void> {
  return AsyncStorage.removeItem(key).catch(() => {});
}

export async function isHomeNoticeSeen(uid: string): Promise<boolean> {
  return (await get(partnerKeys.homeSeen(uid))) != null;
}
export function markHomeNoticeSeen(uid: string): Promise<void> {
  return set(partnerKeys.homeSeen(uid), new Date().toISOString());
}

export async function arePartnerTipsEnabled(uid: string): Promise<boolean> {
  return (await get(partnerKeys.tipsOff(uid))) == null;
}
export function setPartnerTipsEnabled(uid: string, enabled: boolean): Promise<void> {
  return enabled ? remove(partnerKeys.tipsOff(uid)) : set(partnerKeys.tipsOff(uid), '1');
}

export async function readSportTipState(uid: string): Promise<SportTipState> {
  const [off, dismissed, last] = await Promise.all([
    get(partnerKeys.tipsOff(uid)), get(partnerKeys.sportTipDismissed(uid)), get(partnerKeys.sportTipLastShown(uid)),
  ]);
  const lastMs = last == null ? null : Number(last);
  return { tipsEnabled: off == null, dismissed: dismissed != null, lastShownAt: lastMs != null && Number.isFinite(lastMs) ? lastMs : null };
}
export function markSportTipShown(uid: string, nowMs: number): Promise<void> {
  return set(partnerKeys.sportTipLastShown(uid), String(nowMs));
}
export function dismissSportTip(uid: string): Promise<void> {
  return set(partnerKeys.sportTipDismissed(uid), new Date().toISOString());
}
