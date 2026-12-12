import { supabase } from '@/lib/supabase';
import { healthGrantStatus, loadHealthGrantConnections } from '@/services/healthService';
import type { HealthRolePreset } from '@/types/health';

// Übersicht «Ich teile» (03.12.2026): alle laufenden und geplanten Freigaben
// über alle eigenen Hunde. Nur lesen; Bearbeiten bleibt im Freigabe-Bildschirm.

export interface MyShareGrant {
  id: string; personName: string | null; role: HealthRolePreset;
  startsAt: string; expiresAt: string | null; status: 'active' | 'future';
}
export interface MyShareDog { dogId: string; dogName: string; grants: MyShareGrant[]; emergencyCard?: { expiresAt: string | null } | null; }
type CardRow = { dog_id: string; expires_at: string | null; revoked_at: string | null; dogs?: { name?: string | null } | null };

type Row = { id: string; dog_id: string; grantee_user_id: string; role_preset: HealthRolePreset; starts_at: string; expires_at: string | null; revoked_at: string | null; dogs?: { name?: string | null } | null };

export function groupMyShares(rows: Row[], names: Map<string, string | null>, now = new Date(), cards: CardRow[] = []): MyShareDog[] {
  const byDog = new Map<string, MyShareDog>();
  // Notfallkarten (Teil 4): nur aktive, eine pro Hund reicht für die Übersicht.
  for (const card of cards) {
    if (card.revoked_at || (card.expires_at && Date.parse(card.expires_at) <= now.getTime())) continue;
    const dog = byDog.get(card.dog_id) ?? { dogId: card.dog_id, dogName: card.dogs?.name ?? '', grants: [] };
    dog.emergencyCard = { expiresAt: card.expires_at };
    byDog.set(card.dog_id, dog);
  }
  for (const row of rows) {
    const status = healthGrantStatus(row, now);
    if (status !== 'active' && status !== 'future') continue;
    const dog = byDog.get(row.dog_id) ?? { dogId: row.dog_id, dogName: row.dogs?.name ?? '', grants: [] };
    dog.grants.push({ id: row.id, personName: names.get(row.grantee_user_id) ?? null, role: row.role_preset, startsAt: row.starts_at, expiresAt: row.expires_at, status });
    byDog.set(row.dog_id, dog);
  }
  for (const dog of byDog.values()) {
    dog.grants.sort((a, b) => (a.status === b.status ? 0 : a.status === 'active' ? -1 : 1)
      || (Date.parse(a.expiresAt ?? '9999-12-31') - Date.parse(b.expiresAt ?? '9999-12-31')));
  }
  return [...byDog.values()].sort((a, b) => a.dogName.localeCompare(b.dogName));
}

// Abgelaufene Freigaben und Notfallkarten (Geteilt aufräumen, 12.12.2026):
// nur zum Anzeigen «Abgelaufen · n», höchstens 30 Tage zurück. Widerrufene
// (bewusst beendete) Einträge zählen nicht dazu.
export const EXPIRED_WINDOW_DAYS = 30;
export interface ExpiredShare { id: string; kind: 'grant' | 'card'; dogId: string; dogName: string; personName: string | null; expiredAt: string }

export function groupExpiredShares(rows: Row[], names: Map<string, string | null>, now = new Date(), cards: CardRow[] = []): ExpiredShare[] {
  const from = now.getTime() - EXPIRED_WINDOW_DAYS * 86_400_000;
  const inWindow = (iso: string | null) => !!iso && Date.parse(iso) <= now.getTime() && Date.parse(iso) >= from;
  const out: ExpiredShare[] = [];
  for (const card of cards) {
    if (card.revoked_at || !inWindow(card.expires_at)) continue;
    out.push({ id: `card:${card.dog_id}:${card.expires_at}`, kind: 'card', dogId: card.dog_id, dogName: card.dogs?.name ?? '', personName: null, expiredAt: card.expires_at as string });
  }
  for (const row of rows) {
    if (row.revoked_at || !inWindow(row.expires_at)) continue;
    out.push({ id: row.id, kind: 'grant', dogId: row.dog_id, dogName: row.dogs?.name ?? '', personName: names.get(row.grantee_user_id) ?? null, expiredAt: row.expires_at as string });
  }
  return out.sort((a, b) => Date.parse(b.expiredAt) - Date.parse(a.expiredAt));
}

export interface MySharesOverview { dogs: MyShareDog[]; expired: ExpiredShare[] }

export async function loadMyShares(): Promise<MyShareDog[]> {
  return (await loadMySharesOverview()).dogs;
}

export async function loadMySharesOverview(): Promise<MySharesOverview> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('not_signed_in');
  const [grants, connections, cards] = await Promise.all([
    supabase.from('dog_health_access_grants')
      .select('id,dog_id,grantee_user_id,role_preset,starts_at,expires_at,revoked_at,dogs(name)')
      .eq('owner_id', user.id).is('revoked_at', null).order('created_at', { ascending: false }).limit(200),
    loadHealthGrantConnections(),
    // Fehlt die Tabelle noch (Migration 20261209120000), bleibt die Übersicht ohne Notfallkarte.
    supabase.from('dog_emergency_cards').select('dog_id,expires_at,revoked_at,dogs(name)').eq('owner_id', user.id).is('revoked_at', null).limit(100),
  ]);
  if (grants.error) throw new Error('my_shares_unavailable');
  const names = new Map<string, string | null>((connections.data ?? []).map(c => [c.counterpartId, c.counterpartName || c.counterpartUsername || null]));
  const rows = (grants.data ?? []) as unknown as Row[];
  const cardRows = cards.error ? [] : (cards.data ?? []) as unknown as CardRow[];
  const now = new Date();
  return { dogs: groupMyShares(rows, names, now, cardRows), expired: groupExpiredShares(rows, names, now, cardRows) };
}

// Betreuung schneller finden (09.12.2026): laufende bzw. nächste Betreuung eines
// eigenen Hundes für Hundeprofil und Hundeliste. Laufende vor geplanter Betreuung.
export function currentCare(dog: MyShareDog | undefined): MyShareGrant | null {
  const care = (dog?.grants ?? []).filter(grant => grant.role === 'caregiver');
  return care.find(grant => grant.status === 'active') ?? care.find(grant => grant.status === 'future') ?? null;
}
