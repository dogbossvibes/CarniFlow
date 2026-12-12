// Anyvis — reine Logik: Kontakte, Trainer:innen und Gruppenchats in
// einer Gesprächsliste. Keine Netzwerkaufrufe, damit testbar.

export type ConnectKind = 'contact' | 'trainer' | 'client' | 'group';

export interface ConnectConversation {
  key: string;
  kind: ConnectKind;
  title: string | null;
  /** 1:1-Chat: eigene Verbindung, über die der Chat geöffnet wird. */
  connectionId?: string;
  groupId?: string;
  counterpartId?: string;
  lastText: string | null;
  lastSender: string | null;
  lastMine: boolean;
  lastAt: string | null;
  unread: number;
}

export interface ConnectOverview {
  conversations: ConnectConversation[];
  contacts: number;
  trainers: number;
  groups: number;
  incomingRequests: number;
  /** Ungelesene Nachrichten + offene Kontaktanfragen (Zahl oben rechts). */
  badge: number;
}

export interface RawConnection {
  id: string;
  owner_user_id: string;
  connected_user_id: string;
  connection_type: string;
  status: string;
  connection_name?: string | null;
}

export interface RawLastMessage {
  chat_id: string;
  sender_id: string;
  message_type: string;
  content: string | null;
  created_at: string;
}

export interface RawGroupInboxItem {
  groupId: string;
  title: string | null;
  lastText: string | null;
  /** Letzte Nachricht hat Bilder (Text kann dann leer sein). */
  lastImage?: boolean;
  lastSender: string | null;
  lastMine: boolean;
  lastAt: string | null;
  unread: number;
}

export interface PreviewLabels { voice: string; image: string; video: string }

export function previewText(type: string, content: string | null, labels: PreviewLabels): string | null {
  if (type === 'voice') return labels.voice;
  if (type === 'image') return labels.image;
  if (type === 'video') return labels.video;
  return content?.trim() ? content : null;
}

/**
 * Baut die Gesprächsliste. Kontakte haben je Person zwei Verbindungen (eine pro
 * Richtung); beide gehören zu einem Gespräch, geöffnet wird über die eigene.
 */
export function buildConversations(args: {
  me: string;
  connections: RawConnection[];
  names: Map<string, string | null>;
  chatByConnection: Map<string, string>;
  unreadByChat: Map<string, number>;
  lastMessages: RawLastMessage[];
  groups: RawGroupInboxItem[];
  labels: PreviewLabels;
}): ConnectConversation[] {
  const { me, connections, names, chatByConnection, unreadByChat, lastMessages, groups, labels } = args;
  const lastByChat = new Map<string, RawLastMessage>();
  for (const m of lastMessages) {
    const prev = lastByChat.get(m.chat_id);
    if (!prev || prev.created_at < m.created_at) lastByChat.set(m.chat_id, m);
  }

  type Acc = { conv: ConnectConversation; chatIds: string[] };
  const byKey = new Map<string, Acc>();
  for (const c of connections) {
    if (c.status !== 'accepted') continue;
    const iAmOwner = c.owner_user_id === me;
    if (!iAmOwner && c.connected_user_id !== me) continue;
    const other = iAmOwner ? c.connected_user_id : c.owner_user_id;
    let kind: ConnectKind;
    if (c.connection_type === 'contact') kind = 'contact';
    else if (c.connection_type === 'trainer_client') kind = iAmOwner ? 'trainer' : 'client';
    else continue;
    const key = kind === 'contact' ? `contact:${other}` : `${kind}:${c.id}`;
    let acc = byKey.get(key);
    if (!acc) {
      acc = {
        conv: {
          key, kind, title: c.connection_name?.trim() || names.get(other) || null,
          connectionId: c.id, counterpartId: other,
          lastText: null, lastSender: null, lastMine: false, lastAt: null, unread: 0,
        },
        chatIds: [],
      };
      byKey.set(key, acc);
    }
    // Kontakt: der Chat öffnet über die eigene Verbindung.
    if (kind === 'contact' && iAmOwner) acc.conv.connectionId = c.id;
    const chatId = chatByConnection.get(c.id);
    if (chatId) acc.chatIds.push(chatId);
  }

  const out: ConnectConversation[] = [];
  for (const { conv, chatIds } of byKey.values()) {
    for (const chatId of chatIds) {
      conv.unread += unreadByChat.get(chatId) ?? 0;
      const last = lastByChat.get(chatId);
      if (last && (!conv.lastAt || conv.lastAt < last.created_at)) {
        conv.lastAt = last.created_at;
        conv.lastMine = last.sender_id === me;
        conv.lastText = previewText(last.message_type, last.content, labels);
      }
    }
    out.push(conv);
  }
  for (const g of groups) {
    out.push({
      key: `group:${g.groupId}`, kind: 'group', title: g.title, groupId: g.groupId,
      // Nur Bilder ohne Text: «Bild» wie im 1:1-Chat.
      lastText: g.lastText ?? (g.lastImage ? labels.image : null), lastSender: g.lastSender, lastMine: g.lastMine, lastAt: g.lastAt, unread: g.unread,
    });
  }
  return sortConversations(out);
}

/** Ungelesene zuerst nicht nötig: neueste Nachricht zuerst, Gespräche ohne Nachricht nach Name. */
export function sortConversations(list: ConnectConversation[]): ConnectConversation[] {
  return [...list].sort((a, b) => {
    if (a.lastAt && b.lastAt) return b.lastAt.localeCompare(a.lastAt);
    if (a.lastAt) return -1;
    if (b.lastAt) return 1;
    return (a.title ?? '').localeCompare(b.title ?? '');
  });
}

export function summarize(conversations: ConnectConversation[], incomingRequests: number): ConnectOverview {
  const unread = conversations.reduce((n, c) => n + Math.max(0, c.unread), 0);
  return {
    conversations,
    contacts: conversations.filter(c => c.kind === 'contact').length,
    trainers: conversations.filter(c => c.kind === 'trainer').length,
    groups: conversations.filter(c => c.kind === 'group').length,
    incomingRequests,
    badge: unread + Math.max(0, incomingRequests),
  };
}

export function parseGroupInbox(raw: unknown): RawGroupInboxItem[] {
  if (!Array.isArray(raw)) return [];
  const out: RawGroupInboxItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r.group_id !== 'string') continue;
    const last = r.last && typeof r.last === 'object' ? r.last as Record<string, unknown> : null;
    const deleted = last ? (last.sender_deleted === true || (!last.sender_id && last.mine !== true)) : false;
    out.push({
      groupId: r.group_id,
      title: typeof r.title === 'string' ? r.title : null,
      lastText: last && typeof last.body === 'string' && last.body.trim() ? last.body : null,
      lastImage: last?.has_images === true,
      lastSender: last ? (deleted ? null : typeof last.sender_name === 'string' ? last.sender_name : null) : null,
      lastMine: last?.mine === true,
      lastAt: last && typeof last.created_at === 'string' ? last.created_at : null,
      unread: typeof r.unread === 'number' ? r.unread : Number(r.unread) || 0,
    });
  }
  return out;
}

/** Zahl für ein Abzeichen: ab 100 «99+». */
export function badgeText(n: number): string | null {
  if (!n || n <= 0) return null;
  return n > 99 ? '99+' : String(n);
}
