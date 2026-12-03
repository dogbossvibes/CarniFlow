import { supabase } from '@/lib/supabase';
import { healthGrantStatus, loadHealthGrantConnections } from '@/services/healthService';
import type { HealthRolePreset } from '@/types/health';

// Übersicht «Ich teile» (03.12.2026): alle laufenden und geplanten Freigaben
// über alle eigenen Hunde. Nur lesen; Bearbeiten bleibt im Freigabe-Bildschirm.

export interface MyShareGrant {
  id: string; personName: string | null; role: HealthRolePreset;
  startsAt: string; expiresAt: string | null; status: 'active' | 'future';
}
export interface MyShareDog { dogId: string; dogName: string; grants: MyShareGrant[]; }

type Row = { id: string; dog_id: string; grantee_user_id: string; role_preset: HealthRolePreset; starts_at: string; expires_at: string | null; revoked_at: string | null; dogs?: { name?: string | null } | null };

export function groupMyShares(rows: Row[], names: Map<string, string | null>, now = new Date()): MyShareDog[] {
  const byDog = new Map<string, MyShareDog>();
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

export async function loadMyShares(): Promise<MyShareDog[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('not_signed_in');
  const [grants, connections] = await Promise.all([
    supabase.from('dog_health_access_grants')
      .select('id,dog_id,grantee_user_id,role_preset,starts_at,expires_at,revoked_at,dogs(name)')
      .eq('owner_id', user.id).is('revoked_at', null).order('created_at', { ascending: false }).limit(200),
    loadHealthGrantConnections(),
  ]);
  if (grants.error) throw new Error('my_shares_unavailable');
  const names = new Map<string, string | null>((connections.data ?? []).map(c => [c.counterpartId, c.counterpartName || c.counterpartUsername || null]));
  return groupMyShares((grants.data ?? []) as unknown as Row[], names);
}
