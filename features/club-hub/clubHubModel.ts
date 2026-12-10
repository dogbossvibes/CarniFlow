import type { TrainingGroup } from '@/features/tracking-exchange/groups/groupModels';
import type { GroupClub } from '@/features/subscription/clubPlan';
import type { ClubExam } from '@/features/tracking-exchange/groups/examService';
import type { TrainingPlan } from '@/features/tracking-exchange/groups/planService';
import { sortExams } from '@/features/training-groups/exams/examLogic';

// Vereinshub: reine Logik ohne React, damit sie getestet werden kann.
// Der Hub zeigt nur, was die Gruppen-RPCs dem Konto heute schon liefern.
// Rechte entscheidet weiterhin der Server; hier wird nur ein- und ausgeblendet.

export type HubRole = 'owner' | 'organizer' | 'member';

export interface HubEntry {
  groupId: string;
  title: string;
  role: HubRole;
  memberCount: number;
  /** Organisator:innen ohne Besitzer:in. Fehlt in älteren Offline-Ständen. */
  organizerCount?: number;
  /** null = Gruppe ohne laufendes Vereins-Abo («noch nicht freigeschaltet»). */
  club: GroupClub | null;
}

export function hubRole(group: TrainingGroup, userId: string): HubRole {
  if (group.ownerUserId === userId) return 'owner';
  return group.members.some(m => m.userId === userId && m.isOrganizer) ? 'organizer' : 'member';
}

const ROLE_ORDER: Record<HubRole, number> = { owner: 0, organizer: 1, member: 2 };

/** Aktive Gruppen als Hub-Einträge: freigeschaltete Vereine zuerst, dann nach Rolle und Name. */
export function buildHubEntries(groups: readonly TrainingGroup[], clubs: ReadonlyMap<string, GroupClub | null>, userId: string): HubEntry[] {
  return groups
    .filter(g => g.status === 'active')
    .map(g => ({ groupId: g.groupId, title: g.title, role: hubRole(g, userId), memberCount: g.members.length,
      organizerCount: g.members.filter(m => m.isOrganizer && m.userId !== g.ownerUserId).length, club: clubs.get(g.groupId) ?? null }))
    .sort((a, b) => (a.club ? 0 : 1) - (b.club ? 0 : 1) || ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.title.localeCompare(b.title));
}

/** Gespeicherte Wahl, sonst der erste freigeschaltete Verein. Ohne Verein: null (Erklärseite). */
export function pickEntry(entries: readonly HubEntry[], storedId: string | null): HubEntry | null {
  const stored = storedId ? entries.find(e => e.groupId === storedId) : undefined;
  if (stored) return stored;
  return entries.find(e => e.club) ?? null;
}

/** Leitung = Besitzer:in oder Organisator:in. Ob die Rechte greifen (Platz), prüft der Server bei jeder Aktion. */
export function isLead(entry: HubEntry): boolean {
  return entry.role !== 'member';
}

/** Nächster Trainingstag ab jetzt (veröffentlicht oder gestartet). */
export function nextPlan(plans: readonly TrainingPlan[], nowMs: number): TrainingPlan | null {
  const open = plans.filter(p => (p.status === 'published' || p.status === 'started') && p.startsAtMs >= nowMs - 6 * 3600_000);
  open.sort((a, b) => a.startsAtMs - b.startsAtMs);
  return open[0] ?? null;
}

/** Nächste Prüfung (heute oder später, nicht abgesagt), sonst die zuletzt durchgeführte. */
export function nextExam(exams: readonly ClubExam[], today: string): ClubExam | null {
  const sorted = sortExams(exams.filter(e => e.status !== 'cancelled'), today);
  return sorted[0] ?? null;
}

/** Tage bis zum Datum (YYYY-MM-DD) ab heute; negativ = vorbei. */
export function daysUntil(isoDate: string, today: string): number {
  const a = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
  const b = Date.UTC(+isoDate.slice(0, 4), +isoDate.slice(5, 7) - 1, +isoDate.slice(8, 10));
  return Math.round((b - a) / 86400_000);
}

// ── Offline: zuletzt geladener Stand ────────────────────────────────────────
// Nur Anzeige-Daten des eigenen Kontos (Gruppenname, Rolle, Zahlen, nächster Termin).
// Keine Mitgliederlisten, keine Namen anderer Personen.

export interface HubSnapshot {
  savedAtMs: number;
  entries: HubEntry[];
  selectedId: string | null;
  plan: { title: string; startsAtMs: number } | null;
  exam: { examId: string; title: string; examDate: string; startersCount: number } | null;
}

export function serializeSnapshot(s: HubSnapshot): string {
  return JSON.stringify({ v: 1, ...s, entries: s.entries.map(e => ({ ...e, club: e.club ? { ...e.club, seatUserIds: undefined } : null })) });
}

export function parseSnapshot(raw: string | null): HubSnapshot | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Partial<HubSnapshot> & { v?: number };
    if (d.v !== 1 || !Array.isArray(d.entries) || typeof d.savedAtMs !== 'number') return null;
    const entries = d.entries.filter((e): e is HubEntry => !!e && typeof e.groupId === 'string' && typeof e.title === 'string'
      && (e.role === 'owner' || e.role === 'organizer' || e.role === 'member') && typeof e.memberCount === 'number');
    return {
      savedAtMs: d.savedAtMs,
      entries,
      selectedId: typeof d.selectedId === 'string' ? d.selectedId : null,
      plan: d.plan && typeof d.plan.title === 'string' && typeof d.plan.startsAtMs === 'number' ? d.plan : null,
      exam: d.exam && typeof d.exam.examId === 'string' && typeof d.exam.examDate === 'string' ? d.exam : null,
    };
  } catch {
    return null;
  }
}
