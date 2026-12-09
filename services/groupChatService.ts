import { supabase } from '@/lib/supabase';
import {
  isSendError, parseGroupChatMessage, parseGroupChatPage, parseGroupChatSummary,
  type GroupChatMessage, type GroupChatPage, type GroupChatSendError, type GroupChatSummary,
} from '@/features/community/groupChatModel';
import { isReportResult, type ReportReason, type ReportResult } from '@/features/community/model';

// Gruppenchat: alles über die RPCs aus 20261206140000_group_chat.sql. Die App hat
// keine direkten Rechte auf die Tabellen.

export async function listGroupChat(groupId: string, before?: string | null): Promise<{ page: GroupChatPage | null; error: boolean }> {
  const { data, error } = await supabase.rpc('group_chat_list', { p_group: groupId, p_before: before ?? null, p_limit: 50 });
  if (error) return { page: null, error: true };
  return { page: parseGroupChatPage(data), error: false };
}

export async function getGroupChatSummary(groupId: string): Promise<GroupChatSummary | null> {
  const { data, error } = await supabase.rpc('group_chat_summary', { p_group: groupId });
  if (error) return null;
  return parseGroupChatSummary(data);
}

export async function sendGroupChat(groupId: string, body: string): Promise<{ message: GroupChatMessage | null; error: GroupChatSendError | null }> {
  const { data, error } = await supabase.rpc('group_chat_send', { p_group: groupId, p_body: body });
  if (error || !data || typeof data !== 'object') return { message: null, error: 'failed' };
  const r = data as { message?: unknown; error?: unknown };
  if (r.error) return { message: null, error: isSendError(r.error) ? r.error : 'failed' };
  const message = parseGroupChatMessage(r.message);
  return message ? { message, error: null } : { message: null, error: 'failed' };
}

export async function markGroupChatRead(groupId: string): Promise<void> {
  await supabase.rpc('group_chat_mark_read', { p_group: groupId });
}

export async function withdrawGroupChatMessage(messageId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('group_chat_withdraw', { p_message: messageId });
  return !error && data === true;
}

export async function hideGroupChatMessage(messageId: string, hidden = true): Promise<boolean> {
  const { data, error } = await supabase.rpc('group_chat_hide', { p_message: messageId, p_hidden: hidden });
  return !error && data === true;
}

export async function reportGroupChatMessage(input: {
  messageId: string; reason: ReportReason; note?: string | null; alsoBlock?: boolean;
}): Promise<ReportResult> {
  const { data, error } = await supabase.rpc('group_chat_report', {
    p_message: input.messageId, p_reason: input.reason,
    p_note: input.note?.trim() ? input.note.trim() : null, p_also_block: input.alsoBlock === true,
  });
  if (error) return 'failed';
  return isReportResult(data) ? data : 'failed';
}

/** null liest den Stand, true/false setzt ihn. Ergebnis null = Fehler. */
export async function groupChatNotifySetting(enabled?: boolean): Promise<boolean | null> {
  const { data, error } = await supabase.rpc('group_chat_notify_setting', { p_enabled: enabled ?? null });
  if (error || typeof data !== 'boolean') return null;
  return data;
}

/** Mitteilung beenden (nicht mehr oben anheften). */
export async function unpinGroupChatMessage(messageId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('group_chat_unpin', { p_message: messageId });
  return !error && data === true;
}

/** Mini-Umfrage: abstimmen (1..n) oder Stimme zurücknehmen (null). Ergebnis: aktualisierte Nachricht. */
export async function voteGroupPoll(messageId: string, option: number | null): Promise<{ message: GroupChatMessage | null; error: 'closed' | 'failed' | null }> {
  const { data, error } = await supabase.rpc('group_poll_vote', { p_message: messageId, p_option: option });
  if (error || !data || typeof data !== 'object') return { message: null, error: 'failed' };
  const r = data as { error?: unknown };
  if (r.error) return { message: null, error: r.error === 'closed' ? 'closed' : 'failed' };
  const message = parseGroupChatMessage(data);
  return message ? { message, error: null } : { message: null, error: 'failed' };
}

/** Mini-Umfrage beenden (in allen Gruppen derselben Umfrage). */
export async function closeGroupPoll(messageId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('group_poll_close', { p_message: messageId });
  return !error && data === true;
}
