import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { getGroupClub, type GroupClub } from '@/features/subscription/clubPlan';
import { isoDay } from '@/features/exam-plan/model';
import { canManageGroup, type TrainingGroup } from '@/features/tracking-exchange/groups/groupModels';
import type { ClubExam } from '@/features/tracking-exchange/groups/examService';
import type { TrainingPlan } from '@/features/tracking-exchange/groups/planService';
import { groupErrorCode, useGroupServices } from '@/features/training-groups/groupHub';
import { buildAgenda, nextDeadline, planYesCount, type AgendaRow } from './clubOverviewModel';

export interface ClubOverviewData {
  group: TrainingGroup;
  /** Alle aktiven Gruppen, die das Konto leitet (Vereinswahl oben). */
  leadGroups: { groupId: string; title: string }[];
  club: GroupClub | null;
  agenda: AgendaRow[];
  exams: ClubExam[];
  plans: TrainingPlan[];
  canPlan: boolean;
  canPlanExam: boolean;
  requestCount: number;
  deadline: ReturnType<typeof nextDeadline>;
  today: string;
}

/** Höchstens so viele Trainingstage werden für die Zusagen einzeln geladen. */
const YES_LOOKUPS = 6;

/**
 * Lädt die Vereins-Übersicht nur lesend über die bestehenden Gruppen-RPCs. Schreibt nie.
 * Fehlt etwas (z. B. ältere Server-Stufe), bleibt der Teil leer statt die Seite zu sperren.
 */
export function useClubOverview(groupId: string) {
  const services = useGroupServices();
  const [data, setData] = useState<ClubOverviewData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);

  const load = useCallback(async () => {
    const { groups, join, plans, exams, userId } = services;
    if (!groups || !join || !groupId) return;
    const token = ++generation.current;
    try {
      const list = await groups.list();
      const group = list.groups.find(g => g.groupId === groupId) ?? null;
      if (!group) { if (token === generation.current) setError('GROUP_NOT_FOUND'); return; }
      const manage = canManageGroup(group, userId);
      const [club, p, e, requests] = await Promise.all([
        getGroupClub(groupId).catch(() => null),
        plans ? plans.list(groupId).catch(() => null) : Promise.resolve(null),
        exams ? exams.list(groupId).catch(() => null) : Promise.resolve(null),
        manage ? join.pending(groupId).catch(() => []) : Promise.resolve([]),
      ]);
      const today = isoDay(new Date());
      const nowMs = p?.serverNowMs ?? Date.now();
      const base = buildAgenda({ plans: p?.plans ?? [], exams: e?.exams ?? [], today, nowMs });
      const toCount = base.filter(r => r.kind === 'plan' && r.status !== 'draft').slice(0, YES_LOOKUPS);
      const yesByPlan = new Map<string, number>();
      if (plans) {
        await Promise.all(toCount.map(async r => {
          try { yesByPlan.set(r.id, planYesCount((await plans.get(r.id)).plan.entries)); } catch { /* Zahl bleibt offen */ }
        }));
      }
      if (token !== generation.current) return;
      setData({
        group,
        leadGroups: list.groups.filter(g => g.status === 'active' && canManageGroup(g, userId)).map(g => ({ groupId: g.groupId, title: g.title })),
        club,
        agenda: buildAgenda({ plans: p?.plans ?? [], exams: e?.exams ?? [], today, nowMs, yesByPlan }),
        exams: e?.exams ?? [], plans: p?.plans ?? [],
        canPlan: p?.canPlan === true, canPlanExam: e?.canPlan === true,
        requestCount: requests.length,
        deadline: nextDeadline(e?.exams ?? [], today),
        today,
      });
      setError(null);
    } catch (err) {
      if (token === generation.current) setError(groupErrorCode(err));
    }
  }, [services, groupId]);

  useFocusEffect(useCallback(() => { void load(); return () => { generation.current++; }; }, [load]));
  return { data, error, reload: load };
}
