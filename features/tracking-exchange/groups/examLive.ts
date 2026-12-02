import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';

// Prüfungsplaner live: Signal «hat sich geändert» und Anwesenheit auf dem privaten Kanal exam:<id>.
// Server: supabase/migrations/20261204120000_training_group_exam_live.sql.
// Das Signal trägt keine Inhalte; der Stand wird danach über die bestehenden Schnittstellen geladen.
// Fehlt Realtime (alte App-Umgebung, Server ohne Migration), bleibt alles wie bisher: Laden beim Öffnen.

export type ExamLiveArea = 'exam' | 'ground' | 'result';
export interface ExamLiveSignal { examId: string; area: ExamLiveArea; atMs: number; byUserId: string | null }
export interface ExamPresence { userId: string; fieldId: string | null }

const AREAS: readonly string[] = ['exam', 'ground', 'result'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Signal streng lesen; Unbekanntes wird verworfen (null). */
export function parseSignal(value: unknown, examId: string): ExamLiveSignal | null {
  if (!value || typeof value !== 'object') return null;
  const r = value as Record<string, unknown>;
  if (r.examId !== examId || typeof r.area !== 'string' || !AREAS.includes(r.area)) return null;
  const atMs = typeof r.atMs === 'number' && Number.isFinite(r.atMs) ? r.atMs : 0;
  const by = typeof r.byUserId === 'string' && UUID.test(r.byUserId) ? r.byUserId : null;
  return { examId, area: r.area as ExamLiveArea, atMs, byUserId: by };
}

/** Anwesende aus dem Presence-Zustand, ohne mich selbst, je Person einmal. */
export function othersPresent(state: Record<string, unknown[]>, me: string | null): ExamPresence[] {
  const out = new Map<string, ExamPresence>();
  for (const metas of Object.values(state)) {
    for (const m of metas ?? []) {
      const r = (m ?? {}) as Record<string, unknown>;
      if (typeof r.userId !== 'string' || !UUID.test(r.userId) || r.userId === me) continue;
      const fieldId = typeof r.fieldId === 'string' && UUID.test(r.fieldId) ? r.fieldId : null;
      const prev = out.get(r.userId);
      if (!prev || (!prev.fieldId && fieldId)) out.set(r.userId, { userId: r.userId, fieldId });
    }
  }
  return [...out.values()];
}

type Channel = {
  on: (type: string, filter: Record<string, unknown>, cb: (payload: unknown) => void) => Channel;
  subscribe: (cb?: (status: string) => void) => Channel;
  track: (state: Record<string, unknown>) => Promise<unknown>;
  presenceState: () => Record<string, unknown[]>;
};
type Client = { channel?: (topic: string, opts: unknown) => Channel; removeChannel?: (c: Channel) => unknown };

/**
 * Live-Kanal einer Prüfung. onSignal wird (gebündelt) bei jeder Änderung aufgerufen.
 * fieldId = Feld, das ich gerade bearbeite (für «Anna bearbeitet»). Gibt Anwesende und ob live verbunden zurück.
 */
export function useExamLive(examId: string, userId: string | null, onSignal: (s: ExamLiveSignal) => void,
  fieldId: string | null = null, client: Client = supabase as unknown as Client) {
  const [present, setPresent] = useState<ExamPresence[]>([]);
  const [live, setLive] = useState(false);
  const handler = useRef(onSignal);
  const channelRef = useRef<Channel | null>(null);
  useEffect(() => { handler.current = onSignal; }, [onSignal]);

  useEffect(() => {
    if (!examId || !userId || typeof client.channel !== 'function') return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let pending: ExamLiveSignal | null = null;
    let channel: Channel;
    try {
      channel = client.channel(`exam:${examId}`, { config: { private: true, presence: { key: userId } } });
      channel
        .on('broadcast', { event: 'changed' }, msg => {
          const s = parseSignal((msg as { payload?: unknown })?.payload, examId);
          if (!s) return;
          pending = s;
          // mehrere Signale kurz hintereinander (z. B. Prüfung + Startliste) bündeln
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => { if (pending) handler.current(pending); pending = null; }, 400);
        })
        .on('presence', { event: 'sync' }, () => setPresent(othersPresent(channel.presenceState(), userId)))
        .subscribe(status => {
          setLive(status === 'SUBSCRIBED');
          if (status === 'SUBSCRIBED') void channel.track({ userId, fieldId: null }).catch(() => undefined);
        });
      channelRef.current = channel;
    } catch { return; }
    return () => {
      if (timer) clearTimeout(timer);
      channelRef.current = null;
      setLive(false); setPresent([]);
      try { client.removeChannel?.(channel); } catch { /* bereits getrennt */ }
    };
  }, [examId, userId, client]);

  useEffect(() => {
    const ch = channelRef.current;
    if (ch && live && userId) void ch.track({ userId, fieldId }).catch(() => undefined);
  }, [fieldId, live, userId]);

  return { present, live };
}
