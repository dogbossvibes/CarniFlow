import { supabase } from '@/lib/supabase';
import { getOrCreateChat, sendMessage } from '@/services/chatService';
import {
  directAnnouncementText, parseAnnounceResult, parseAttendance, parseCancelResult, parseConfirmation, parseHubGroups,
  parseUpcomingTrainings,
  type AnnounceError, type AnnounceResult, type AttendanceList, type AttendanceStatus, type CancelError,
  type CourseConfirmation, type HubGroup, type UpcomingTraining,
} from '@/features/trainer-hub/model';
import { parseCourseMatrix, parseWebOverview, type CourseMatrix, type WebOverview } from '@/features/trainer-hub/webModel';
import { parsePlanReminder, type PlanReminder, type ReminderMinutes } from '@/features/training-groups/plans/reminder';

// Trainer Hub: Gruppen und Mitteilungen über die RPCs aus
// 20261215120000_trainer_announcements.sql. Einzelne Kund:innen bekommen die
// Mitteilung als normale 1:1-Nachricht über den bestehenden Chat.

// Trainer-Hub-Werkzeuge brauchen Trainer-Abo oder Vereinsplatz in der Gruppe (Server-Trigger,
// 20261219120000). Die Ablehnung zeigt den bestehenden Hinweis «nicht erlaubt».
const clubPlanRequired = (error: { message?: string } | null) => /CLUB_PLAN_REQUIRED/.test(error?.message ?? '');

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
  if (error) return { result: null, error: clubPlanRequired(error) ? 'no_access' : 'failed' };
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

// ── Stufe 3 (20261215140000_trainer_cancel_polls.sql) ──

/** Mini-Umfrage an Gruppen (gleiche Rechte und Antwortform wie Mitteilungen). */
export async function createGroupPoll(input: {
  groupIds: string[]; question: string; options: string[]; anonymous: boolean; closesAt: string | null;
}): Promise<{ result: AnnounceResult | null; error: AnnounceError | null }> {
  const { data, error } = await supabase.rpc('group_poll_create', {
    p_groups: input.groupIds, p_question: input.question.trim(), p_options: input.options,
    p_anonymous: input.anonymous, p_closes_at: input.closesAt,
  });
  if (error) return { result: null, error: clubPlanRequired(error) ? 'no_access' : 'failed' };
  return parseAnnounceResult(data);
}

export async function listUpcomingTrainings(): Promise<{ trainings: UpcomingTraining[]; error: boolean }> {
  const { data, error } = await supabase.rpc('trainer_upcoming_trainings');
  if (error) return { trainings: [], error: true };
  return { trainings: parseUpcomingTrainings(data), error: false };
}

export async function cancelTrainings(input: { planIds: string[]; title: string; body: string }): Promise<{ cancelled: number; groupIds: string[]; error: CancelError | null }> {
  const { data, error } = await supabase.rpc('trainer_cancel_trainings', {
    p_plans: input.planIds, p_title: input.title.trim(), p_body: input.body.trim(),
  });
  if (error) return { cancelled: 0, groupIds: [], error: clubPlanRequired(error) ? 'no_access' : 'failed' };
  return parseCancelResult(data);
}

// ── Stufe 4: Kurs mit Anwesenheit (20261216130000_plan_attendance.sql) ──

export async function getAttendance(planId: string): Promise<{ list: AttendanceList | null; error: boolean }> {
  const { data, error } = await supabase.rpc('plan_attendance_list', { p_plan: planId });
  if (error) return { list: null, error: true };
  return { list: parseAttendance(data), error: false };
}

export async function setAttendance(planId: string, userId: string, status: AttendanceStatus): Promise<boolean> {
  const { data, error } = await supabase.rpc('plan_attendance_set', { p_plan: planId, p_user: userId, p_status: status });
  return !error && !!data && typeof data === 'object' && (data as { ok?: unknown }).ok === true;
}

export async function getCourseConfirmation(groupId: string, userId?: string | null): Promise<CourseConfirmation | null> {
  const { data, error } = await supabase.rpc('course_confirmation', { p_group: groupId, p_user: userId ?? null });
  if (error) return null;
  return parseConfirmation(data);
}

// ── Trainer Hub im Browser + Erinnerung (20261217120000_trainer_web_reminders.sql) ──

export async function getPlanReminder(planId: string): Promise<PlanReminder | null> {
  const { data, error } = await supabase.rpc('plan_reminder_get', { p_plan: planId });
  if (error) return null;
  return parsePlanReminder(data);
}

export async function setPlanReminder(planId: string, minutes: ReminderMinutes): Promise<boolean> {
  const { data, error } = await supabase.rpc('plan_reminder_set', { p_plan: planId, p_minutes: minutes });
  return !error && !!data && typeof data === 'object' && (data as { ok?: unknown }).ok === true;
}

export async function getTrainerWebOverview(): Promise<WebOverview> {
  const { data, error } = await supabase.rpc('trainer_web_overview');
  if (error) throw new Error('OVERVIEW_FAILED');
  return parseWebOverview(data);
}

export async function getCourseMatrix(groupId: string): Promise<CourseMatrix | null> {
  const { data, error } = await supabase.rpc('course_attendance_matrix', { p_group: groupId });
  if (error) throw new Error('COURSE_FAILED');
  return parseCourseMatrix(data);
}

export async function setCourseMinPresent(groupId: string, min: number | null): Promise<boolean> {
  const { data, error } = await supabase.rpc('course_min_present_set', { p_group: groupId, p_min: min });
  return !error && !!data && typeof data === 'object' && (data as { ok?: unknown }).ok === true;
}
