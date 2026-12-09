import { supabase } from '@/lib/supabase';
import {
  batchRequest, parseBatchResult, parseMyTrainings, parseSignupState,
  type BatchError, type BatchForm, type MyTrainings, type SignupState, type SignupStatus,
} from '@/features/trainings/model';

// Termine ausgeben und «Meine Trainings» (20261218120000_plan_signups.sql).
// Ältere Server ohne diese Funktionen liefern einen Fehler; die App zeigt dann nichts an.

export async function getMyTrainings(): Promise<{ data: MyTrainings | null; error: boolean }> {
  let res;
  try { res = await supabase.rpc('my_trainings'); } catch { return { data: null, error: true }; }
  const { data, error } = res;
  if (error) return { data: null, error: true };
  return { data: parseMyTrainings(data), error: false };
}

export async function createBatch(form: BatchForm): Promise<{ batchId: string; plans: number; notified: number } | { error: BatchError }> {
  const { data, error } = await supabase.rpc('plan_batch_create', { p_request: batchRequest(form) });
  if (error) {
    const msg = error.message ?? '';
    return { error: /CLUB_PLAN_REQUIRED/.test(msg) ? 'club' : /ACTIVE_REQUIRED/.test(msg) ? 'active' : 'failed' };
  }
  return parseBatchResult(data);
}

export type SignupError = 'closed' | 'no_access' | 'invalid' | 'failed';

export async function setSignup(planId: string, join: boolean): Promise<{ status: SignupStatus } | { error: SignupError }> {
  const { data, error } = await supabase.rpc('plan_signup_set', { p_plan: planId, p_join: join });
  if (error || !data || typeof data !== 'object') return { error: 'failed' };
  const r = data as Record<string, unknown>;
  if (r.status === 'in' || r.status === 'wait' || r.status === 'out') return { status: r.status };
  return { error: r.error === 'closed' || r.error === 'no_access' || r.error === 'invalid' ? r.error : 'failed' };
}

export async function joinBatch(batchId: string): Promise<number | null> {
  const { data, error } = await supabase.rpc('plan_signup_batch_join', { p_batch: batchId });
  if (error || !data || typeof data !== 'object') return null;
  const n = Number((data as Record<string, unknown>).joined);
  return Number.isFinite(n) ? n : null;
}

export interface PlanSignupInfo extends SignupState { isLead: boolean; batchId: string | null }

/** Anmeldestand eines Trainingstags; null bei fremdem Plan oder älterem Server. */
export async function getPlanSignup(planId: string): Promise<PlanSignupInfo | null> {
  let res;
  try { res = await supabase.rpc('plan_signup_get', { p_plan: planId }); } catch { return null; }
  const { data, error } = res;
  if (error || !data || typeof data !== 'object') return null;
  const r = data as Record<string, unknown>;
  return { ...parseSignupState(r), isLead: r.is_lead === true, batchId: typeof r.batch_id === 'string' ? r.batch_id : null };
}
