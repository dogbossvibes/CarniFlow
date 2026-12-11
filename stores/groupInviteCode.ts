import AsyncStorage from '@react-native-async-storage/async-storage';
import { GROUP_CODE_LENGTH, type GroupJoinCode } from '@/features/tracking-exchange/groups/joinService';

// Zuletzt erstellter Einladungscode je Konto und Gruppe, nur auf diesem Gerät.
// Vereinscodes gelten 30 Tage (Migration 20261221120000_club_invite_link.sql). Ohne Merken müsste
// die Leitung beim nächsten Öffnen einen neuen Code erstellen, und der entwertet den schon
// geteilten Link. Gespeichert wird nur der eigene Code der Leitung, keine Personendaten.
const key = (userId: string, groupId: string) => `anyvo.groups.inviteCode.v1:${userId}:${groupId}`;

export function parseStoredInviteCode(raw: string | null, groupId: string, nowMs: number): GroupJoinCode | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<GroupJoinCode>;
    if (v.groupId !== groupId || typeof v.code !== 'string' || v.code.length !== GROUP_CODE_LENGTH || !/^[0-9A-F]+$/.test(v.code)) return null;
    if (typeof v.expiresAtMs !== 'number' || v.expiresAtMs <= nowMs || typeof v.maxUses !== 'number') return null;
    return { groupId, code: v.code, expiresAtMs: v.expiresAtMs, maxUses: v.maxUses };
  } catch {
    return null;
  }
}

export async function loadInviteCode(userId: string, groupId: string, nowMs: number = Date.now()): Promise<GroupJoinCode | null> {
  try { return parseStoredInviteCode(await AsyncStorage.getItem(key(userId, groupId)), groupId, nowMs); } catch { return null; }
}

export async function saveInviteCode(userId: string, code: GroupJoinCode): Promise<void> {
  try { await AsyncStorage.setItem(key(userId, code.groupId), JSON.stringify(code)); } catch { /* best effort */ }
}

export async function forgetInviteCode(userId: string, groupId: string): Promise<void> {
  try { await AsyncStorage.removeItem(key(userId, groupId)); } catch { /* best effort */ }
}

/** setTimeout läuft bei mehr als ~24,8 Tagen über und feuert sofort: darum begrenzen. */
export const MAX_TIMER_MS = 2_000_000_000;
export function codeTimerDelay(expiresAtMs: number, nowMs: number): number {
  return Math.min(MAX_TIMER_MS, Math.max(0, expiresAtMs - nowMs));
}
