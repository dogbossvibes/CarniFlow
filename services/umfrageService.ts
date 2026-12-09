import { supabase } from '@/lib/supabase';
import { parseCreate, parsePollResults, type CreateError, type PollResults, type Teilnahme } from '@/features/umfrage/model';
import type { Antwort, NeuerTermin, TrainerUmfrage, UmfrageAntwort, UmfrageTermin } from '@/types/umfrage';

// TT.MM.JJJJ → YYYY-MM-DD (Postgres date)
function toISODate(ch: string): string | null {
  const m = ch.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (!m) return null;
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}
function toTime(hm: string): string {
  return /^\d{1,2}:\d{2}$/.test(hm.trim()) ? `${hm.trim()}:00` : hm.trim();
}

export async function createUmfrage(args: {
  trainerId: string; trainerName: string; arten: string[]; notiz: string;
  termine: NeuerTermin[]; kundenIds: string[];
}): Promise<{ error: string | null }> {
  const { data: umfrage, error } = await supabase
    .from('trainer_umfragen')
    .insert({ trainer_id: args.trainerId, trainer_name: args.trainerName, training_arten: args.arten, notiz: args.notiz || null })
    .select()
    .single();
  if (error || !umfrage) return { error: error?.message ?? 'Fehler beim Anlegen.' };

  const terminRows = args.termine.map(t => ({
    umfrage_id: umfrage.id,
    datum:       toISODate(t.datum),
    uhrzeit_von: toTime(t.von),
    uhrzeit_bis: t.bis ? toTime(t.bis) : toTime(t.von),
    ort:         t.ort || null,
  }));
  if (terminRows.some(r => !r.datum)) return { error: 'Ungültiges Datum (TT.MM.JJJJ).' };

  const { error: tErr } = await supabase.from('umfrage_termine').insert(terminRows);
  if (tErr) return { error: tErr.message };

  if (args.kundenIds.length) {
    const inv = args.kundenIds.map(uid => ({ umfrage_id: umfrage.id, user_id: uid }));
    const { error: iErr } = await supabase.from('umfrage_einladungen').insert(inv);
    if (iErr) return { error: iErr.message };

    // Eingeladene per Push benachrichtigen (best-effort; Edge-Function notify-appointment).
    supabase.functions.invoke('notify-appointment', {
      body: { umfrage_id: umfrage.id, trainer_name: args.trainerName, training_arten: args.arten },
    }).catch(() => {});
  }
  return { error: null };
}

export function getUmfrage(id: string) {
  return supabase.from('trainer_umfragen').select('*').eq('id', id).single();
}

export function getTermine(umfrageId: string) {
  return supabase.from('umfrage_termine').select('*').eq('umfrage_id', umfrageId).order('datum').order('uhrzeit_von');
}

export function getAntworten(umfrageId: string) {
  return supabase.from('umfrage_antworten').select('*').eq('umfrage_id', umfrageId);
}

export function saveAntwort(terminId: string, umfrageId: string, userId: string, antwort: Antwort) {
  return supabase
    .from('umfrage_antworten')
    .upsert({ termin_id: terminId, umfrage_id: umfrageId, user_id: userId, antwort }, { onConflict: 'termin_id,user_id' });
}

// Umfragen, zu denen ich eingeladen bin.
export async function getMyInvitations(userId: string): Promise<TrainerUmfrage[]> {
  const { data: inv } = await supabase.from('umfrage_einladungen').select('umfrage_id').eq('user_id', userId);
  const ids = (inv ?? []).map(i => i.umfrage_id);
  if (!ids.length) return [];
  const { data } = await supabase.from('trainer_umfragen').select('*').in('id', ids).order('created_at', { ascending: false });
  return (data as TrainerUmfrage[]) ?? [];
}

// Vom Trainer angelegte Umfragen.
export async function getMyUmfragen(trainerId: string): Promise<TrainerUmfrage[]> {
  const { data } = await supabase.from('trainer_umfragen').select('*').eq('trainer_id', trainerId).order('created_at', { ascending: false });
  return (data as TrainerUmfrage[]) ?? [];
}

export type { TrainerUmfrage, UmfrageTermin, UmfrageAntwort };

// ── Terminumfrage 2 (Trainer Hub Stufe 2, Migration 20261215130000_umfrage_groups.sql) ──


export async function createUmfrageV2(input: {
  titel: string; arten: string[]; notiz: string; trainerName: string;
  termine: { datum: string; von: string; bis: string; ort: string }[];
  groupIds: string[]; userIds: string[]; antwortBis: string | null; plaetze: number | null;
  namenSichtbar: boolean; erinnerung: boolean;
}): Promise<{ umfrageId: string | null; invited: number; skippedGroups: number; error: CreateError | null }> {
  const { data, error } = await supabase.rpc('umfrage_create_v2', { p_request: {
    titel: input.titel.trim() || null, arten: input.arten, notiz: input.notiz.trim() || null, trainer_name: input.trainerName.trim() || null,
    termine: input.termine, group_ids: input.groupIds, user_ids: input.userIds, antwort_bis: input.antwortBis,
    plaetze: input.plaetze, namen_sichtbar: input.namenSichtbar, erinnerung: input.erinnerung,
  } });
  // Terminumfrage an Gruppen braucht Vereinsplatz in der Gruppe oder Trainer-Abo (Server-Trigger
  // 20261219120000, errcode 42501, message CLUB_PLAN_REQUIRED).
  if (error) return { umfrageId: null, invited: 0, skippedGroups: 0, error: /CLUB_PLAN_REQUIRED/.test(error.message ?? '') ? 'club_plan' : 'failed' };
  const res = parseCreate(data);
  // Push an alle Eingeladenen über die bestehende Edge Function (prüft Trainer:in serverseitig).
  if (res.umfrageId) supabase.functions.invoke('notify-appointment', { body: { umfrage_id: res.umfrageId } }).catch(() => {});
  return res;
}

export async function getUmfrageResults(umfrageId: string): Promise<{ results: PollResults | null; error: boolean }> {
  const { data, error } = await supabase.rpc('umfrage_results', { p_umfrage: umfrageId });
  if (error) return { results: null, error: true };
  return { results: parsePollResults(data), error: false };
}

export async function festlegenUmfrage(umfrageId: string, terminId: string): Promise<{ ok: boolean; error: string | null }> {
  const { data, error } = await supabase.rpc('umfrage_festlegen', { p_umfrage: umfrageId, p_termin: terminId });
  if (error || !data || typeof data !== 'object') return { ok: false, error: 'failed' };
  const r = data as { ok?: boolean; error?: string };
  return r.ok ? { ok: true, error: null } : { ok: false, error: r.error ?? 'failed' };
}

export async function setTeilnahme(umfrageId: string, zusage: boolean): Promise<Teilnahme | null> {
  const { data, error } = await supabase.rpc('umfrage_teilnahme_setzen', { p_umfrage: umfrageId, p_zusage: zusage });
  if (error || !data || typeof data !== 'object') return null;
  const s = (data as { status?: unknown }).status;
  return s === 'zugesagt' || s === 'warteliste' || s === 'abgesagt' ? s : null;
}

export async function erinnernUmfrage(umfrageId: string): Promise<{ reminded: number | null; error: string | null }> {
  const { data, error } = await supabase.rpc('umfrage_erinnern', { p_umfrage: umfrageId });
  if (error || !data || typeof data !== 'object') return { reminded: null, error: 'failed' };
  const r = data as { reminded?: number; error?: string };
  return typeof r.reminded === 'number' ? { reminded: r.reminded, error: null } : { reminded: null, error: r.error ?? 'failed' };
}
