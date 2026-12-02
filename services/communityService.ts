import { supabase } from '@/lib/supabase';
import {
  isReportResult, parseProfileView, settingsFromRow, settingsToRow,
  type BadgeSnapshotItem, type CommunityProfileView, type ProfileSettings, type ReportReason, type ReportResult,
} from '@/features/community/model';

// Community: Melden, Chat-Sperre, Profil für Kontakte.
// Server: supabase/migrations/20261205120000_community_report_profile.sql.
// Meldungen und fremde Profile laufen ausschliesslich über die RPCs; die eigene
// Profilzeile ist per RLS nur für einen selbst les- und schreibbar.

export async function submitReport(input: {
  reportedUserId: string;
  reason: ReportReason;
  note?: string | null;
  messageId?: string | null;
  alsoBlock?: boolean;
}): Promise<ReportResult> {
  const { data, error } = await supabase.rpc('community_report_submit', {
    p_reported_user: input.reportedUserId,
    p_reason: input.reason,
    p_note: input.note?.trim() ? input.note.trim() : null,
    p_message_id: input.messageId ?? null,
    p_also_block: input.alsoBlock === true,
  });
  if (error) return 'failed';
  return isReportResult(data) ? data : 'failed';
}

/**
 * Darf in diesem Chat geschrieben werden (keine Blockierung)? Bei einem Fehler
 * gilt «ja», damit die bisherige Bedienung nicht ausfällt; der Server prüft
 * beim Senden ohnehin selbst.
 */
export async function canSendInChat(chatId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('connection_chat_send_allowed', { p_chat_id: chatId });
  if (error) return true;
  return data !== false;
}

export async function viewCommunityProfile(userId: string): Promise<{ profile: CommunityProfileView | null; error: boolean }> {
  const { data, error } = await supabase.rpc('community_profile_view', { p_user: userId });
  if (error) return { profile: null, error: true };
  return { profile: parseProfileView(data), error: false };
}

export async function getOwnProfileSettings(userId: string): Promise<ProfileSettings | null> {
  const { data, error } = await supabase.from('community_profiles')
    .select('show_groups, show_sparten, show_dogs, show_badges, show_exams')
    .eq('user_id', userId).maybeSingle();
  if (error) return null;
  return settingsFromRow(data);
}

/** Speichert die Schalter und – wenn Abzeichen sichtbar sind – die Momentaufnahme. */
export async function saveOwnProfileSettings(
  userId: string,
  settings: ProfileSettings,
  badges: readonly BadgeSnapshotItem[] | null,
): Promise<boolean> {
  const row: Record<string, unknown> = { user_id: userId, ...settingsToRow(settings), updated_at: new Date().toISOString() };
  if (settings.badges && badges) {
    row.badges = badges;
    row.badges_updated_at = new Date().toISOString();
  } else if (!settings.badges) {
    // Ausgeschaltet: keine Abzeichen auf dem Server liegen lassen.
    row.badges = [];
    row.badges_updated_at = null;
  }
  const { error } = await supabase.from('community_profiles').upsert(row, { onConflict: 'user_id' });
  return !error;
}
