import { supabase } from '@/lib/supabase';
import { getOrCreateChat, sendMessage } from '@/services/chatService';
import {
  directAnnouncementText, parseAnnounceResult, parseHubGroups,
  type AnnounceError, type AnnounceResult, type HubGroup,
} from '@/features/trainer-hub/model';

// Trainer Hub: Gruppen und Mitteilungen über die RPCs aus
// 20261215120000_trainer_announcements.sql. Einzelne Kund:innen bekommen die
// Mitteilung als normale 1:1-Nachricht über den bestehenden Chat.

export async function listTrainerHubGroups(): Promise<{ groups: HubGroup[]; error: boolean }> {
  const { data, error } = await supabase.rpc('trainer_hub_groups');
  if (error) return { groups: [], error: true };
  return { groups: parseHubGroups(data), error: false };
}

export async function announceToGroups(input: {
  groupIds: string[]; title: string; body: string; pinnedUntil: string | null;
}): Promise<{ result: AnnounceResult | null; error: AnnounceError | null }> {
  const { data, error } = await supabase.rpc('group_announce', {
    p_groups: input.groupIds, p_title: input.title.trim(), p_body: input.body.trim(), p_pinned_until: input.pinnedUntil,
  });
  if (error) return { result: null, error: 'failed' };
  return parseAnnounceResult(data);
}

export interface DirectTarget { connectionId: string; userId: string }

/** 1:1-Nachrichten an Einzelne; liefert die Anzahl erfolgreich gesendeter. */
export async function announceToSingles(input: {
  targets: DirectTarget[]; meId: string; senderName: string; title: string; body: string;
}): Promise<{ sent: number; failed: number }> {
  const content = directAnnouncementText(input.title, input.body);
  let sent = 0; let failed = 0;
  for (const t of input.targets) {
    try {
      const chatId = await getOrCreateChat(t.connectionId);
      if (!chatId) { failed++; continue; }
      const { error } = await sendMessage({
        chatId, senderId: input.meId, recipientId: t.userId, senderName: input.senderName, type: 'text', content,
      });
      if (error) failed++; else sent++;
    } catch { failed++; }
  }
  return { sent, failed };
}
