// Gruppenchat — reine Logik. Server: supabase/migrations/20261206140000_group_chat.sql,
// 20261207120000_group_chat_deleted_account.sql und 20261215120000_trainer_announcements.sql
// (Mitteilungen: kind 'announcement', Titel, Anheften, Gelesen-Zahl).

export const GROUP_CHAT_MAX = 2000;

export type GroupChatState = 'visible' | 'hidden' | 'withdrawn';
export type GroupChatRole = 'leader' | 'member';
export type GroupChatSendError = 'no_access' | 'closed' | 'invalid' | 'rate_limited' | 'failed';
export type GroupChatKind = 'text' | 'announcement';
export const ANNOUNCE_TITLE_MAX = 80;

export interface GroupChatMessage {
  id: string;
  senderId: string | null;
  senderName: string;
  /** Konto der schreibenden Person gelöscht: Anzeige «Gelöschtes Konto». */
  senderDeleted: boolean;
  senderIsLeader: boolean;
  /** Trainer:in der Gruppe (ältere Server: false). */
  senderIsTrainer: boolean;
  mine: boolean;
  body: string | null;
  state: GroupChatState;
  createdAt: string;
  /** Ältere Server kennen nur 'text'. */
  kind: GroupChatKind;
  title: string | null;
  /** Angeheftet bis (ISO), sonst null. */
  pinnedUntil: string | null;
  /** An wie viele Gruppen dieselbe Mitteilung ging. */
  broadcastCount: number | null;
  /** Nur für Absender:in und wer Mitteilungen senden darf; sonst null. */
  readCount: number | null;
  readerTotal: number | null;
}

export interface GroupChatPage {
  role: GroupChatRole;
  canWrite: boolean;
  /** Darf Mitteilungen senden (Leitung oder Trainer:in). Ältere Server: false. */
  canAnnounce: boolean;
  /** Angeheftete Mitteilungen, neueste zuerst (höchstens 3). */
  pinned: GroupChatMessage[];
  /** Älteste zuerst (Anzeigereihenfolge). */
  messages: GroupChatMessage[];
}

export interface GroupChatSummary {
  last: GroupChatMessage | null;
  unread: number;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const count = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
};

export function parseGroupChatMessage(raw: unknown): GroupChatMessage | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = str(r.id); const createdAt = str(r.created_at);
  if (!id || !createdAt) return null;
  const state: GroupChatState = r.state === 'hidden' || r.state === 'withdrawn' ? r.state : 'visible';
  const senderId = str(r.sender_id);
  // Ältere Server senden kein sender_deleted; ohne sender_id ist das Konto gelöscht.
  const senderDeleted = r.sender_deleted === true || (!senderId && r.mine !== true);
  return {
    id,
    senderId,
    senderName: senderDeleted ? '' : str(r.sender_name) ?? '—',
    senderDeleted,
    senderIsLeader: r.sender_is_leader === true,
    senderIsTrainer: r.sender_is_trainer === true,
    mine: r.mine === true,
    body: state === 'visible' ? str(r.body) : null,
    state,
    createdAt,
    kind: r.kind === 'announcement' ? 'announcement' : 'text',
    title: state === 'visible' ? str(r.title) : null,
    pinnedUntil: state === 'visible' ? str(r.pinned_until) : null,
    broadcastCount: count(r.broadcast_count),
    readCount: count(r.read_count),
    readerTotal: count(r.reader_total),
  };
}

/** Server liefert neueste zuerst; die Anzeige braucht älteste zuerst. */
export function parseGroupChatPage(raw: unknown): GroupChatPage | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.role !== 'leader' && r.role !== 'member') return null;
  const list = Array.isArray(r.messages) ? r.messages : [];
  const messages = list.map(parseGroupChatMessage).filter((m): m is GroupChatMessage => m !== null).reverse();
  const pinned = (Array.isArray(r.pinned) ? r.pinned : []).map(parseGroupChatMessage)
    .filter((m): m is GroupChatMessage => m !== null && m.state === 'visible' && m.kind === 'announcement');
  return { role: r.role, canWrite: r.can_write === true, canAnnounce: r.can_announce === true, pinned, messages };
}

export function parseGroupChatSummary(raw: unknown): GroupChatSummary | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const unread = typeof r.unread === 'number' ? r.unread : Number(r.unread);
  return { last: parseGroupChatMessage(r.last), unread: Number.isFinite(unread) && unread > 0 ? Math.floor(unread) : 0 };
}

/** Neue Nachrichten (Senden, Nachladen) ohne Doppelte einfügen, sortiert nach Zeit. */
export function mergeMessages(current: readonly GroupChatMessage[], incoming: readonly GroupChatMessage[]): GroupChatMessage[] {
  const byId = new Map<string, GroupChatMessage>();
  for (const m of current) byId.set(m.id, m);
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
}

/** Tageswechsel zwischen zwei Nachrichten (lokales Datum). */
export function isNewDay(prev: GroupChatMessage | undefined, next: GroupChatMessage): boolean {
  if (!prev) return true;
  const a = new Date(prev.createdAt); const b = new Date(next.createdAt);
  return a.getFullYear() !== b.getFullYear() || a.getMonth() !== b.getMonth() || a.getDate() !== b.getDate();
}

/** Ruhige, feste Farbe pro Person (aus der Sparten-Palette), damit Namen unterscheidbar sind. */
const NAME_COLORS = ['#6BB1B8', '#B89277', '#C4A86A', '#A7B877', '#8FA6C4', '#B48BC6', '#C2B2DA'] as const;
export function nameColor(senderId: string | null): string {
  if (!senderId) return NAME_COLORS[0];
  let h = 0;
  for (let i = 0; i < senderId.length; i++) h = (h * 31 + senderId.charCodeAt(i)) >>> 0;
  return NAME_COLORS[h % NAME_COLORS.length];
}

export function isSendError(v: unknown): v is Exclude<GroupChatSendError, 'failed'> {
  return v === 'no_access' || v === 'closed' || v === 'invalid' || v === 'rate_limited';
}

/** Name für die Anzeige; gelöschte Konten bekommen den übergebenen Text. */
export function senderLabel(m: Pick<GroupChatMessage, 'senderName' | 'senderDeleted'>, deletedLabel: string): string {
  return m.senderDeleted ? deletedLabel : m.senderName;
}

/** Angeheftet, solange pinnedUntil in der Zukunft liegt. */
export function isPinned(m: Pick<GroupChatMessage, 'pinnedUntil' | 'state' | 'kind'>, now: number = Date.now()): boolean {
  if (m.kind !== 'announcement' || m.state !== 'visible' || !m.pinnedUntil) return false;
  const t = Date.parse(m.pinnedUntil);
  return Number.isFinite(t) && t > now;
}
