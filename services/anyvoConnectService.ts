import { supabase } from '@/lib/supabase';
import { listContactRequests } from '@/services/contactService';
import {
  buildConversations, parseGroupInbox, summarize,
  type ConnectOverview, type PreviewLabels, type RawConnection, type RawLastMessage,
} from '@/features/anyvo-connect/connectModel';

// ANYVO Connect: liest Kontakte, Trainer-Verbindungen, 1:1-Chats, Gruppenchats
// und offene Kontaktanfragen. Nur lesend; schreibt nichts.

const LAST_MESSAGE_WINDOW = 400;

export async function loadConnectOverview(me: string, labels: PreviewLabels): Promise<ConnectOverview | null> {
  const { data: connData, error: connError } = await supabase
    .from('connections')
    .select('id, owner_user_id, connected_user_id, connection_type, status, connection_name')
    .or(`owner_user_id.eq.${me},connected_user_id.eq.${me}`)
    .in('connection_type', ['contact', 'trainer_client'])
    .eq('status', 'accepted');
  if (connError) return null;
  const connections = (connData as RawConnection[] | null) ?? [];

  const otherIds = [...new Set(connections.map(c => (c.owner_user_id === me ? c.connected_user_id : c.owner_user_id)))];
  const connIds = connections.map(c => c.id);

  const [namesRes, chatsRes, groupsRes, requestsRes] = await Promise.all([
    otherIds.length
      ? supabase.rpc('get_profile_display_names', { p_ids: otherIds }) as unknown as Promise<{ data: { id: string; full_name: string | null; username: string | null }[] | null }>
      : Promise.resolve({ data: [] as { id: string; full_name: string | null; username: string | null }[] }),
    connIds.length
      ? supabase.from('connection_chats').select('id, connection_id').in('connection_id', connIds)
      : Promise.resolve({ data: [] as { id: string; connection_id: string }[] }),
    supabase.rpc('group_chat_inbox'),
    listContactRequests(),
  ]);

  const names = new Map<string, string | null>(
    (namesRes.data ?? []).map(p => [p.id, p.full_name?.trim() || (p.username ? `@${p.username}` : null)]));
  const chatRows = (chatsRes.data as { id: string; connection_id: string }[] | null) ?? [];
  const chatByConnection = new Map(chatRows.map(r => [r.connection_id, r.id]));
  const chatIds = chatRows.map(r => r.id);

  const unreadByChat = new Map<string, number>();
  let lastMessages: RawLastMessage[] = [];
  if (chatIds.length) {
    const [unreadRes, lastRes] = await Promise.all([
      supabase.from('connection_messages').select('chat_id')
        .in('chat_id', chatIds).neq('sender_id', me).is('read_at', null),
      supabase.from('connection_messages').select('chat_id, sender_id, message_type, content, created_at')
        .in('chat_id', chatIds).order('created_at', { ascending: false }).limit(LAST_MESSAGE_WINDOW),
    ]);
    for (const r of (unreadRes.data as { chat_id: string }[] | null) ?? []) {
      unreadByChat.set(r.chat_id, (unreadByChat.get(r.chat_id) ?? 0) + 1);
    }
    lastMessages = (lastRes.data as RawLastMessage[] | null) ?? [];
  }

  // Gruppen: ohne die Funktion (ältere Datenbank) einfach keine Gruppen.
  const groups = groupsRes.error ? [] : parseGroupInbox(groupsRes.data);
  const incoming = requestsRes.error ? 0 : requestsRes.data.filter(r => r.direction === 'incoming').length;

  const conversations = buildConversations({
    me, connections, names, chatByConnection, unreadByChat, lastMessages, groups, labels,
  });
  return summarize(conversations, incoming);
}
