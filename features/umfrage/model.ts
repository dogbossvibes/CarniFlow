// Terminumfrage 2 (Trainer Hub Stufe 2) — reine Logik, kein React, kein Netz.
// Server: supabase/migrations/20261215130000_umfrage_groups.sql (umfrage_results usw.).
import type { Antwort } from '@/types/umfrage';

export type Teilnahme = 'zugesagt' | 'warteliste' | 'abgesagt';

export interface PollDate { id: string; datum: string; von: string; bis: string; ort: string | null; ja: number; evtl: number; nein: number }
export interface PollPerson { userId: string; name: string; groupIds: string[]; answers: Record<string, Antwort>; teilnahme: Teilnahme | null }
export interface PollResults {
  id: string;
  titel: string | null;
  trainerName: string;
  arten: string[];
  notiz: string | null;
  status: 'offen' | 'abgeschlossen';
  antwortBis: string | null;
  plaetze: number | null;
  namenSichtbar: boolean;
  erinnertAt: string | null;
  festgelegtTerminId: string | null;
  isTrainer: boolean;
  canAnswer: boolean;
  termine: PollDate[];
  mine: Record<string, Antwort>;
  myTeilnahme: Teilnahme | null;
  invited: number;
  answered: number;
  zugesagt: number;
  warteliste: number;
  groups: { groupId: string; title: string }[];
  people: PollPerson[];
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const num = (v: unknown): number => { const n = typeof v === 'number' ? v : Number(v); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; };
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
const answer = (v: unknown): Antwort | null => (v === 'ja' || v === 'evtl' || v === 'nein' ? v : null);
const teil = (v: unknown): Teilnahme | null => (v === 'zugesagt' || v === 'warteliste' || v === 'abgesagt' ? v : null);
function answers(v: unknown): Record<string, Antwort> {
  const out: Record<string, Antwort> = {};
  for (const [k, a] of Object.entries(obj(v))) { const x = answer(a); if (x) out[k] = x; }
  return out;
}

export function parsePollResults(raw: unknown): PollResults | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const u = obj(r.umfrage);
  const id = str(u.id);
  if (!id) return null;
  const termine: PollDate[] = (Array.isArray(r.termine) ? r.termine : []).map(x => {
    const t = obj(x); const tid = str(t.id); const datum = str(t.datum);
    if (!tid || !datum) return null;
    return { id: tid, datum, von: str(t.von) ?? '', bis: str(t.bis) ?? '', ort: str(t.ort), ja: num(t.ja), evtl: num(t.evtl), nein: num(t.nein) };
  }).filter((x): x is PollDate => !!x);
  const people: PollPerson[] = (Array.isArray(r.people) ? r.people : []).map(x => {
    const p = obj(x); const userId = str(p.user_id);
    if (!userId) return null;
    return {
      userId, name: str(p.name) ?? '—',
      groupIds: Array.isArray(p.group_ids) ? p.group_ids.filter((g): g is string => typeof g === 'string') : [],
      answers: answers(p.answers), teilnahme: teil(p.teilnahme),
    };
  }).filter((x): x is PollPerson => !!x);
  const groups = (Array.isArray(r.groups) ? r.groups : []).map(x => {
    const g = obj(x); const groupId = str(g.group_id); const title = str(g.title);
    return groupId && title ? { groupId, title } : null;
  }).filter((x): x is { groupId: string; title: string } => !!x);
  const tn = obj(r.teilnahme);
  const pl = num(u.plaetze);
  return {
    id, titel: str(u.titel), trainerName: str(u.trainer_name) ?? '—',
    arten: Array.isArray(u.arten) ? u.arten.filter((a): a is string => typeof a === 'string') : [],
    notiz: str(u.notiz), status: u.status === 'abgeschlossen' ? 'abgeschlossen' : 'offen',
    antwortBis: str(u.antwort_bis), plaetze: pl > 0 ? pl : null, namenSichtbar: u.namen_sichtbar === true,
    erinnertAt: str(u.erinnert_at), festgelegtTerminId: str(u.festgelegt_termin_id),
    isTrainer: r.is_trainer === true, canAnswer: r.can_answer === true,
    termine, mine: answers(r.mine), myTeilnahme: teil(r.my_teilnahme),
    invited: num(r.invited), answered: num(r.answered), zugesagt: num(tn.zugesagt), warteliste: num(tn.warteliste),
    groups, people,
  };
}

/** Titel für Anzeige: eigener Titel, sonst Trainingsarten. */
export function pollTitle(p: Pick<PollResults, 'titel' | 'arten'>, fallback: string): string {
  return p.titel ?? (p.arten.length ? p.arten.join(', ') : fallback);
}

/** Bester Termin: meiste Ja, dann meiste Evtl., dann früher. */
export function bestDate(termine: readonly PollDate[]): PollDate | null {
  let best: PollDate | null = null;
  for (const t of termine) {
    if (!best || t.ja > best.ja || (t.ja === best.ja && t.evtl > best.evtl)) best = t;
  }
  return best && best.ja + best.evtl > 0 ? best : null;
}

/** Personen nach Gruppe filtern (null = alle). */
export function peopleInGroup(people: readonly PollPerson[], groupId: string | null): PollPerson[] {
  return groupId ? people.filter(p => p.groupIds.includes(groupId)) : [...people];
}

/** Wer noch gar nicht geantwortet hat. */
export function unanswered(people: readonly PollPerson[]): number {
  return people.filter(p => Object.keys(p.answers).length === 0).length;
}

/** 'YYYY-MM-DD' + 'HH:MM' → lokales Date. */
export function localDate(datum: string, hm: string): Date | null {
  const d = datum.match(/^(\d{4})-(\d{2})-(\d{2})$/); const t = hm.match(/^(\d{1,2}):(\d{2})/);
  if (!d) return null;
  return new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), t ? Number(t[1]) : 0, t ? Number(t[2]) : 0);
}

/** TT.MM.JJJJ (UI) → YYYY-MM-DD, sonst null. */
export function isoFromCh(ch: string): string | null {
  const m = ch.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (!m) return null;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  if (d.getMonth() !== Number(m[2]) - 1) return null;
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

/** Frist: Ende des gewählten Tages (lokal 23:59) als ISO. */
export function deadlineIso(day: Date): string {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59, 0, 0).toISOString();
}

export type CreateError = 'invalid' | 'no_recipients' | 'rate_limited' | 'club_plan' | 'failed';
export function parseCreate(raw: unknown): { umfrageId: string | null; invited: number; skippedGroups: number; error: CreateError | null } {
  const r = obj(raw);
  if (r.error === 'invalid' || r.error === 'no_recipients' || r.error === 'rate_limited') return { umfrageId: null, invited: 0, skippedGroups: 0, error: r.error };
  const id = str(r.umfrage_id);
  if (!id) return { umfrageId: null, invited: 0, skippedGroups: 0, error: 'failed' };
  return { umfrageId: id, invited: num(r.invited), skippedGroups: Array.isArray(r.skipped_groups) ? r.skipped_groups.length : 0, error: null };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Push-Tap (data.type = 'umfrage') → Umfrage öffnen; ohne gültige ID die Übersicht. */
export function umfragePath(data: { umfrage_id?: unknown } | undefined): string {
  const id = data?.umfrage_id;
  return typeof id === 'string' && UUID_RE.test(id) ? `/umfrage/${id}` : '/training-hub';
}
