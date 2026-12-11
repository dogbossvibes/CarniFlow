import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { getGroupClub, type GroupClub } from '@/features/subscription/clubPlan';
import { isoDay } from '@/features/exam-plan/model';
import { useGroupServices } from '@/features/training-groups/groupHub';
import type { OwnJoinRequest } from '@/features/tracking-exchange/groups/joinService';
import { buildHubEntries, isLead, nextExam, nextPlan, parseSnapshot, pickEntry, serializeSnapshot, type HubEntry, type HubSnapshot } from './clubHubModel';

export type HubStatus = 'loading' | 'ready' | 'offline' | 'error';

export interface ClubHubState {
  status: HubStatus;
  entries: HubEntry[];
  selected: HubEntry | null;
  plan: HubSnapshot['plan'];
  exam: HubSnapshot['exam'];
  canPlanExam: boolean;
  savedAtMs: number | null;
  /** Wartende Beitrittsanfragen im gewählten Verein (nur Leitung, nur online). */
  pendingRequests: number;
  /** Eigene offene Beitrittsanfragen («Anfrage gesendet»), nur online. */
  ownRequests: OwnJoinRequest[];
}

const EMPTY: ClubHubState = { status: 'loading', entries: [], selected: null, plan: null, exam: null, canPlanExam: false, savedAtMs: null, pendingRequests: 0, ownRequests: [] };

export const hubStorageKey = (userId: string) => `anyvo.clubHub.v1.${userId}`;

/**
 * Lädt die Vereinsgruppen des Kontos (nur lesend, bestehende RPCs) und merkt sich den letzten Stand
 * auf dem Gerät für die Offline-Anzeige. Schreibt nie auf den Server.
 */
export function useClubHub() {
  const services = useGroupServices();
  const userId = services.userId;
  const [state, setState] = useState<ClubHubState>(EMPTY);
  const generation = useRef(0);
  const selectedRef = useRef<string | null>(null);

  const load = useCallback(async (wantId?: string | null) => {
    const { groups, plans, exams, join } = services;
    if (!userId || !groups) { setState({ ...EMPTY, status: 'error' }); return; }
    const token = ++generation.current;
    const key = hubStorageKey(userId);
    let cached: HubSnapshot | null = null;
    try { cached = parseSnapshot(await AsyncStorage.getItem(key)); } catch { cached = null; }
    if (token !== generation.current) return;
    const storedId = wantId !== undefined ? wantId : (selectedRef.current ?? cached?.selectedId ?? null);
    // Sofort den letzten Stand zeigen, solange frisch geladen wird.
    if (cached && cached.entries.length > 0) {
      setState(prev => (prev.status === 'loading' ? {
        status: 'loading', entries: cached!.entries, selected: pickEntry(cached!.entries, storedId),
        plan: cached!.plan, exam: cached!.exam, canPlanExam: false, savedAtMs: cached!.savedAtMs, pendingRequests: 0, ownRequests: [],
      } : prev));
    }
    try {
      // Eigene Anfragen parallel laden; ein Fehler hier blendet nur den Hinweis aus.
      const ownPromise = join ? join.mine().catch(() => [] as OwnJoinRequest[]) : Promise.resolve([] as OwnJoinRequest[]);
      const list = await groups.list();
      const active = list.groups.filter(g => g.status === 'active');
      const clubs = new Map<string, GroupClub | null>(
        await Promise.all(active.map(async g => [g.groupId, await getGroupClub(g.groupId)] as const)));
      const entries = buildHubEntries(active, clubs, userId);
      const selected = pickEntry(entries, storedId);
      let plan: HubSnapshot['plan'] = null;
      let exam: HubSnapshot['exam'] = null;
      let canPlanExam = false;
      let pendingRequests = 0;
      if (selected?.club) {
        const [p, e, pending] = await Promise.all([
          plans ? plans.list(selected.groupId).catch(() => null) : Promise.resolve(null),
          exams ? exams.list(selected.groupId).catch(() => null) : Promise.resolve(null),
          join && isLead(selected) ? join.pending(selected.groupId).catch(() => null) : Promise.resolve(null),
        ]);
        pendingRequests = pending?.length ?? 0;
        const np = p ? nextPlan(p.plans, p.serverNowMs) : null;
        plan = np ? { title: np.title, startsAtMs: np.startsAtMs } : null;
        const ne = e ? nextExam(e.exams, isoDay(new Date())) : null;
        exam = ne ? { examId: ne.examId, title: ne.title, examDate: ne.examDate, startersCount: ne.startersCount } : null;
        canPlanExam = e?.canPlan === true;
      }
      const ownRequests = await ownPromise;
      if (token !== generation.current) return;
      const savedAtMs = Date.now();
      selectedRef.current = selected?.groupId ?? null;
      setState({ status: 'ready', entries, selected, plan, exam, canPlanExam, savedAtMs, pendingRequests, ownRequests });
      AsyncStorage.setItem(key, serializeSnapshot({ savedAtMs, entries, selectedId: selected?.groupId ?? null, plan, exam })).catch(() => {});
    } catch {
      if (token !== generation.current) return;
      // Ohne Netz: letzter Stand bleibt sichtbar. Nichts wird gelöscht.
      if (cached && cached.entries.length > 0) {
        const selected = pickEntry(cached.entries, storedId);
        setState({ status: 'offline', entries: cached.entries, selected, plan: selected?.groupId === cached.selectedId ? cached.plan : null,
          exam: selected?.groupId === cached.selectedId ? cached.exam : null, canPlanExam: false, savedAtMs: cached.savedAtMs,
          pendingRequests: 0, ownRequests: [] });
      } else {
        setState({ ...EMPTY, status: 'error' });
      }
    }
  }, [services, userId]);

  useFocusEffect(useCallback(() => { void load(); return () => { generation.current++; }; }, [load]));
  // Kontowechsel: alten Stand nicht weiter zeigen.
  useEffect(() => { selectedRef.current = null; }, [userId]);

  const select = useCallback((groupId: string) => {
    selectedRef.current = groupId;
    void load(groupId);
  }, [load]);

  return { ...state, reload: () => load(), select };
}
