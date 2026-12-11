import { supabase } from '@/lib/supabase';
import type { NewTrainerProfile, TrainerProfile, TrainerSearchResult } from '@/types/trainer';

export type RedeemTrainerCodeStatus =
  | 'success'
  | 'invalid_code'
  | 'inactive_trainer'
  | 'already_connected'
  | 'self_connection'
  | 'forbidden'
  | 'server_error';

export interface RedeemTrainerCodeResult {
  status: RedeemTrainerCodeStatus;
  connectionId: string | null;
}

// Trainer-Code im Format CANIS-4827.
function genCode(): string {
  return `CANIS-${Math.floor(1000 + Math.random() * 9000)}`;
}

// Eingabe auf das kanonische Format CANIS-XXXX bringen (toleriert
// "canis-4827", "CANIS4827", "4827", Leerzeichen).
export function normalizeCode(raw: string): string {
  let v = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (v.startsWith('CANIS')) v = v.slice(5);
  v = v.slice(0, 4);
  return v ? `CANIS-${v}` : '';
}

/** Geteilter Trainer-Link: Webseite anyvo.app/beitreten, Code im Fragment. Von dort öffnet die App /trainer?code=. */
export const TRAINER_WEB_LINK_PREFIX = 'https://anyvo.app/beitreten#trainer=';

export function trainerInviteLink(code: string): string {
  return `${TRAINER_WEB_LINK_PREFIX}${encodeURIComponent(normalizeCode(code))}`;
}

// PostgREST-or-Filter vor Injection schützen.
function sanitize(q: string): string {
  return q.replace(/[^a-zA-Z0-9äöüÄÖÜß -]/g, '').trim();
}

export function getMyTrainerProfile(userId: string) {
  return supabase
    .from('trainer_profiles')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
}

export async function createTrainerProfile(userId: string, data: NewTrainerProfile) {
  const existing = await getMyTrainerProfile(userId);
  if (existing.data) return { data: existing.data as TrainerProfile, error: null };

  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: row, error } = await supabase
      .from('trainer_profiles')
      .insert({ user_id: userId, ...data, code: genCode() })
      .select('*')
      .single();
    if (!error) {
      await supabase.from('profiles').update({ role: 'trainer' }).eq('id', userId);
      return { data: row as TrainerProfile, error: null };
    }
    if (error.code === '23505') {
      const afterConflict = await getMyTrainerProfile(userId);
      if (afterConflict.data) return { data: afterConflict.data as TrainerProfile, error: null };
      continue; // Code-Kollision ohne eigenes Profil: neuen Code versuchen.
    }
    return { data: null, error };
  }
  return { data: null, error: { message: 'Code-Generierung fehlgeschlagen' } };
}

export function updateTrainerProfile(userId: string, patch: Partial<NewTrainerProfile>) {
  return supabase.from('trainer_profiles').update(patch).eq('user_id', userId).select('*').single();
}

async function attachNames(rows: { user_id: string; code: string; bio: string | null; location: string | null; specialties: string[]; is_verified: boolean }[]): Promise<TrainerSearchResult[]> {
  if (!rows.length) return [];
  // Diese ids sind Trainer-Profile (trainer_profiles-Suchtreffer): die RPC
  // (20260926080000) löst sie unabhängig von einer bestehenden Verbindung
  // auf, exakt wie die frühere profiles_select-Ausnahme "role = 'trainer'".
  const ids = rows.map(r => r.user_id);
  const { data: profs } = await supabase.rpc('get_profile_display_names', { p_ids: ids }) as
    { data: { id: string; full_name: string | null; username: string | null }[] | null };
  const nameById = new Map((profs ?? []).map(p => [p.id, p.full_name]));
  return rows.map(r => ({
    trainerId:   r.user_id,
    name:        nameById.get(r.user_id) ?? null,
    code:        r.code,
    bio:         r.bio,
    location:    r.location,
    specialties: r.specialties ?? [],
    isVerified:  r.is_verified,
  }));
}

// Trainersuche nur mit Zustimmung (11.12.2026, Migration 20261220130000):
// gezeigt werden nur Profile mit listed_in_search = true. Fehlt die Spalte noch
// (Migration nicht eingespielt, Fehler 42703), bleibt die Suche wie bisher.
export async function searchTrainers(query: string): Promise<TrainerSearchResult[]> {
  const q = sanitize(query);
  const build = (optIn: boolean) => {
    let req = supabase
      .from('trainer_profiles')
      .select('user_id,code,bio,location,specialties,is_verified')
      .limit(25);
    if (optIn) req = req.eq('listed_in_search', true);
    if (q) req = req.or(`code.ilike.%${q}%,location.ilike.%${q}%,bio.ilike.%${q}%`);
    return req;
  };
  let { data, error } = await build(true);
  if (error && (error as { code?: string }).code === '42703') ({ data, error } = await build(false));
  return attachNames(error ? [] : data ?? []);
}

/** Schalter im Trainer-Profil. null = Spalte noch nicht vorhanden (Schalter ausblenden). */
export async function getTrainerSearchListing(userId: string): Promise<boolean | null> {
  const { data, error } = await supabase.from('trainer_profiles').select('listed_in_search').eq('user_id', userId).limit(1).maybeSingle();
  if (error || !data) return null;
  const v = (data as { listed_in_search?: unknown }).listed_in_search;
  return typeof v === 'boolean' ? v : null;
}

export async function setTrainerSearchListing(userId: string, listed: boolean): Promise<boolean> {
  const { error } = await supabase.from('trainer_profiles').update({ listed_in_search: listed }).eq('user_id', userId);
  return !error;
}

export async function findTrainerByCode(code: string): Promise<TrainerSearchResult | null> {
  const clean = normalizeCode(code);
  if (!clean) return null;
  const { data } = await supabase
    .from('trainer_profiles')
    .select('user_id,code,bio,location,specialties,is_verified')
    .eq('code', clean)
    .maybeSingle();
  if (!data) return null;
  const [res] = await attachNames([data]);
  return res ?? null;
}

export function redeemTrainerCodeMessage(status: RedeemTrainerCodeStatus): string {
  switch (status) {
    case 'success': return 'Trainer verbunden.';
    case 'invalid_code': return 'Code nicht gefunden.';
    case 'inactive_trainer': return 'Dieses Trainerprofil ist momentan nicht aktiv.';
    case 'already_connected': return 'Du bist bereits mit diesem Trainer verbunden.';
    case 'self_connection': return 'Du kannst dich nicht mit dir selbst verbinden.';
    case 'forbidden': return 'Diese Verbindung ist nicht erlaubt.';
    default: return 'Verbindung konnte nicht erstellt werden. Bitte später erneut versuchen.';
  }
}

export async function redeemTrainerCode(rawCode: string): Promise<RedeemTrainerCodeResult> {
  const code = normalizeCode(rawCode);
  if (!code) return { status: 'invalid_code', connectionId: null };

  const rpc = await supabase.rpc('redeem_trainer_code', { p_code: code });
  if (!rpc.error && Array.isArray(rpc.data) && rpc.data[0]?.status) {
    const row = rpc.data[0] as { status: RedeemTrainerCodeStatus; connection_id?: string | null };
    return { status: row.status, connectionId: row.connection_id ?? null };
  }

  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) return { status: 'forbidden', connectionId: null };

  const trainer = await findTrainerByCode(code);
  if (!trainer) return { status: 'invalid_code', connectionId: null };
  if (trainer.trainerId === user.id) return { status: 'self_connection', connectionId: null };

  const existing = await supabase
    .from('connections')
    .select('id,status')
    .eq('owner_user_id', user.id)
    .eq('connected_user_id', trainer.trainerId)
    .eq('connection_type', 'trainer_client')
    .limit(1)
    .maybeSingle();

  if (existing.error) return { status: 'server_error', connectionId: null };
  if (existing.data) return { status: 'already_connected', connectionId: existing.data.id as string };

  const inserted = await supabase
    .from('connections')
    .insert({
      owner_user_id: user.id,
      connected_user_id: trainer.trainerId,
      status: 'accepted',
      created_by: 'owner',
      connection_type: 'trainer_client',
    })
    .select('id')
    .single();

  if (inserted.error) {
    if (inserted.error.code === '23505') return { status: 'already_connected', connectionId: null };
    if (inserted.error.code === '42501') return { status: 'forbidden', connectionId: null };
    return { status: 'server_error', connectionId: null };
  }

  const connectionId = inserted.data.id as string;
  const perms = await supabase.from('connection_permissions').insert({ connection_id: connectionId });
  if (perms.error && perms.error.code === '42501') return { status: 'forbidden', connectionId };

  return { status: 'success', connectionId };
}
