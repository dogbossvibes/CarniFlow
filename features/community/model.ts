import { BADGES, MAX_TIER, type BadgeId, type BadgeProgress } from '@/features/badges/model';

// Community (Melden, Profil für Kontakte) — reine Logik ohne Netz oder Speicher.
// Server: supabase/migrations/20261205120000_community_report_profile.sql.

export const REPORT_REASONS = ['harassment', 'spam', 'inappropriate', 'animal_welfare', 'other'] as const;
export type ReportReason = typeof REPORT_REASONS[number];
export type ReportResult = 'ok' | 'invalid' | 'not_allowed' | 'rate_limited' | 'failed';
export const REPORT_NOTE_MAX = 1000;

export const PROFILE_FIELDS = ['groups', 'sparten', 'dogs', 'badges', 'exams'] as const;
export type ProfileField = typeof PROFILE_FIELDS[number];
export type ProfileSettings = Record<ProfileField, boolean>;
export const DEFAULT_SETTINGS: ProfileSettings = { groups: false, sparten: false, dogs: false, badges: false, exams: false };

export interface BadgeSnapshotItem { id: BadgeId; tier: 1 | 2 | 3 }
export interface ProfileDog { name: string; breed: string | null; birthYear: number | null; discipline: string | null }
export interface ProfileExam {
  type: string; level: string | null; date: string; points: number | null; maxPoints: number | null;
  rating: string | null; dogName: string | null;
}
export interface CommunityProfileView {
  userId: string;
  name: string | null;
  username: string | null;
  isSelf: boolean;
  groups: string[] | null;
  sparten: string[] | null;
  dogs: ProfileDog[] | null;
  badges: BadgeSnapshotItem[] | null;
  badgesUpdatedAt: string | null;
  exams: ProfileExam[] | null;
}

const KNOWN_BADGES = new Set<string>(BADGES.map(b => b.id));
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};
const strList = (v: unknown): string[] | null =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : null;

export function isReportResult(value: unknown): value is Exclude<ReportResult, 'failed'> {
  return value === 'ok' || value === 'invalid' || value === 'not_allowed' || value === 'rate_limited';
}

/** Erreichte Abzeichen-Stufen für das Profil, ohne Fortschrittswerte. */
export function badgeSnapshot(badges: readonly BadgeProgress[]): BadgeSnapshotItem[] {
  return badges
    .filter(b => b.tier > 0)
    .map(b => ({ id: b.def.id, tier: b.tier as 1 | 2 | 3 }));
}

export function sanitizeBadgeSnapshot(raw: unknown): BadgeSnapshotItem[] {
  if (!Array.isArray(raw)) return [];
  const out: BadgeSnapshotItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const { id, tier } = item as { id?: unknown; tier?: unknown };
    if (typeof id !== 'string' || !KNOWN_BADGES.has(id)) continue;
    if (tier !== 1 && tier !== 2 && tier !== MAX_TIER) continue;
    out.push({ id: id as BadgeId, tier });
  }
  return out;
}

/** Antwort von community_profile_view. null = nicht sichtbar. */
export function parseProfileView(raw: unknown): CommunityProfileView | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const userId = str(r.user_id);
  if (!userId) return null;
  const dogs = Array.isArray(r.dogs)
    ? r.dogs.flatMap(d => {
        if (!d || typeof d !== 'object') return [];
        const x = d as Record<string, unknown>;
        const name = str(x.name);
        return name ? [{ name, breed: str(x.breed), birthYear: num(x.birth_year), discipline: str(x.discipline) }] : [];
      })
    : null;
  const exams = Array.isArray(r.exams)
    ? r.exams.flatMap(e => {
        if (!e || typeof e !== 'object') return [];
        const x = e as Record<string, unknown>;
        const type = str(x.type); const date = str(x.date);
        return type && date ? [{
          type, date, level: str(x.level), points: num(x.points), maxPoints: num(x.max_points),
          rating: str(x.rating), dogName: str(x.dog_name),
        }] : [];
      })
    : null;
  return {
    userId,
    name: str(r.name),
    username: str(r.username),
    isSelf: r.is_self === true,
    groups: strList(r.groups),
    sparten: strList(r.sparten),
    dogs,
    badges: Array.isArray(r.badges) ? sanitizeBadgeSnapshot(r.badges) : null,
    badgesUpdatedAt: str(r.badges_updated_at),
    exams,
  };
}

export function profileHasContent(p: CommunityProfileView): boolean {
  return Boolean(p.groups?.length || p.sparten?.length || p.dogs?.length || p.badges?.length || p.exams?.length);
}

export function settingsFromRow(row: Partial<Record<`show_${ProfileField}`, unknown>> | null): ProfileSettings {
  if (!row) return { ...DEFAULT_SETTINGS };
  return {
    groups: row.show_groups === true,
    sparten: row.show_sparten === true,
    dogs: row.show_dogs === true,
    badges: row.show_badges === true,
    exams: row.show_exams === true,
  };
}

export function settingsToRow(s: ProfileSettings): Record<`show_${ProfileField}`, boolean> {
  return { show_groups: s.groups, show_sparten: s.sparten, show_dogs: s.dogs, show_badges: s.badges, show_exams: s.exams };
}

/** Kurzer Text einer Nachricht für die Meldung (Medien nur als Art). */
export function messageExcerpt(type: string, content: string | null, labels: { voice: string; image: string; video: string }): string {
  if (type === 'voice') return labels.voice;
  if (type === 'image') return labels.image;
  if (type === 'video') return labels.video;
  const text = (content ?? '').replace(/\s+/g, ' ').trim();
  return text.length > 140 ? `${text.slice(0, 139)}…` : text;
}

export function initialOf(name: string | null, username: string | null): string {
  const source = (name ?? username ?? '?').trim();
  return (source[0] ?? '?').toUpperCase();
}

/** «Fährte» → «faehrte», damit Sparten-Namen aus dem Profil ihre Farbe finden. */
export function sparteKeyOf(label: string): string {
  return label.trim().toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/[^a-z]/g, '');
}
