import { supabase } from '@/lib/supabase';
import {
  createArgs, isCreateError, parseShareFeed, parseShareList, parseSharedItem,
  type ShareAudience, type ShareCreateError, type ShareDraft, type ShareFeed, type SharedItem,
} from '@/features/community/shareModel';
import { isReportResult, type ReportReason, type ReportResult } from '@/features/community/model';

// Fortschritt teilen: alles über die RPCs aus 20261210130000_community_shares.sql.
// Die App hat keine direkten Rechte auf die Tabellen.

export interface ShareGroupTarget { groupId: string; title: string }

/** Notbremse (G1). Fehler oder fehlende Funktion = aus: dann kein Teilen-Knopf. */
export async function sharesEnabled(): Promise<boolean> {
  const { data, error } = await supabase.rpc('community_switches_get');
  if (error || !data || typeof data !== 'object') return false;
  return (data as { shares?: unknown }).shares === true;
}

/** Aktive Gruppen (nicht beendet) als mögliche Zielgruppe. */
export async function listShareGroups(): Promise<ShareGroupTarget[] | null> {
  const { data, error } = await supabase.rpc('group_chat_inbox');
  if (error || !Array.isArray(data)) return null;
  return data.flatMap(raw => {
    const r = raw as { group_id?: unknown; title?: unknown; open?: unknown };
    return typeof r.group_id === 'string' && r.open === true
      ? [{ groupId: r.group_id, title: typeof r.title === 'string' && r.title.trim() ? r.title : '—' }]
      : [];
  }).sort((a, b) => a.title.localeCompare(b.title));
}

export async function createShare(draft: ShareDraft, target: { audience: ShareAudience; groupId: string | null },
  opts: { showDog: boolean; showPoints: boolean; note: string }): Promise<{ item: SharedItem | null; error: ShareCreateError | null }> {
  const { data, error } = await supabase.rpc('community_share_create', createArgs(draft, target, opts));
  if (error || !data || typeof data !== 'object') return { item: null, error: 'failed' };
  const r = data as { share?: unknown; error?: unknown };
  if (r.error) return { item: null, error: isCreateError(r.error) ? r.error : 'failed' };
  const item = parseSharedItem(r.share);
  return item ? { item, error: null } : { item: null, error: 'failed' };
}

export async function listNews(before?: string | null, limit = 20): Promise<ShareFeed | null> {
  const { data, error } = await supabase.rpc('community_share_list', {
    p_scope: 'feed', p_group: null, p_before: before ?? null, p_limit: limit,
  });
  if (error) return null;
  return parseShareFeed(data);
}

export async function listMyShares(): Promise<SharedItem[] | null> {
  const { data, error } = await supabase.rpc('community_share_list', {
    p_scope: 'mine', p_group: null, p_before: null, p_limit: 50,
  });
  if (error) return null;
  return parseShareList(data);
}

export async function markNewsSeen(): Promise<void> {
  await supabase.rpc('community_share_mark_seen');
}

export async function setPaw(shareId: string, on: boolean): Promise<{ paws: number; pawed: boolean } | null> {
  const { data, error } = await supabase.rpc('community_share_react', { p_share: shareId, p_on: on });
  if (error || !data || typeof data !== 'object') return null;
  const r = data as { paws?: unknown; pawed?: unknown; error?: unknown };
  if (r.error || typeof r.paws !== 'number') return null;
  return { paws: r.paws, pawed: r.pawed === true };
}

/** Eigene Karte zurückziehen, per ID oder Schlüssel (z. B. 'exam:<id>'). */
export async function withdrawShare(ref: { id?: string; key?: string }): Promise<boolean> {
  const { data, error } = await supabase.rpc('community_share_withdraw', { p_share: ref.id ?? null, p_key: ref.key ?? null });
  return !error && data === true;
}

export async function hideShare(shareId: string, hidden: boolean): Promise<boolean> {
  const { data, error } = await supabase.rpc('community_share_hide', { p_share: shareId, p_hidden: hidden });
  return !error && data === true;
}

export async function reportShare(input: {
  shareId: string; reason: ReportReason; note?: string | null; alsoBlock?: boolean;
}): Promise<ReportResult> {
  const { data, error } = await supabase.rpc('community_share_report', {
    p_share: input.shareId, p_reason: input.reason,
    p_note: input.note?.trim() ? input.note.trim() : null, p_also_block: input.alsoBlock === true,
  });
  if (error) return 'failed';
  return isReportResult(data) ? data : 'failed';
}

/** Pfoten-Sammelmitteilung: null liest, true/false setzt. Ergebnis null = Fehler. */
export async function pawsNotifySetting(enabled?: boolean): Promise<boolean | null> {
  const { data, error } = await supabase.rpc('community_share_paws_setting', { p_enabled: enabled ?? null });
  if (error || typeof data !== 'boolean') return null;
  return data;
}
