import { mergeLayRecovery } from '@/features/tracking/utils/layRecovery';
import { getLaySessionStatus } from '@/features/tracking/engine/laySessionRuntime';
// Lifecycle-Recovery einer gelegten Fährte (I/O-Teil). Die Entscheidung liegt rein in
// store/trackRecovery.ts. Dieser Service liest nur lokal (AsyncStorage + SQLite),
// schreibt höchstens den hundebasierten Pending-Slot, die Aktive-Fährten-Registry und
// den lokalen Lifecycle-Marker in payload_json. KEINE neue training_session, KEIN
// Quota-Claim, KEIN Remote-Write, kein erfundener Suchlauf, keine Änderung an
// Punkten/Markern/Suchläufen beim Wiederöffnen gelegter Fährten. Explizite Lay-Recovery
// ergänzt ausschliesslich fehlende lokale Pufferdaten vor dem Start. Funktioniert offline.
import { useActiveFaehrten } from '@/features/tracking/store/activeFaehrten';
import { clearPending, listPendingDogIds, loadPending, writePendingNow } from '@/features/tracking/store/trackPersist';
import { useTrackingStore } from '@/features/tracking/store/trackingStore';
import {
  decideSearchDiscard, decideTrackRecovery, durableLifecycle, planReopenCancelled, selfHealPatches, type TrackCancelSource,
  type LocalSessionSnapshot, type RecoveryDecision, type RecoveryRejectReason,
} from '@/features/tracking/store/trackRecovery';
import {
  clearLocalTrackCancelled, closeLocalCancelledTrack, getLocalTrainingSessionById, markLocalTrackCancelled, setLocalTrackLifecycle,
} from '@/features/training/repositories/localTrainingRepository';
import { endLiegezeitNotification } from '@/features/tracking/native/liegezeitNotification';
import { cancelLayReminder } from '@/features/tracking/native/liegezeitReminder';
import {
  deleteSearchPointsBySession, getLayTrackPointsBySession, getSearchPointsBySession, getTrackMarkersBySession, createLocalTrackPointsBatch, createLocalTrackMarker,
} from '@/features/tracking/repositories/localTrackRepository';
import { discardSearchBuffer } from '@/features/tracking/store/searchPersist';
import type { PendingTrack } from '@/features/tracking/store/trackPersist';

export interface TrackRecoveryArgs {
  sessionId: string;
  dogId: string | null | undefined;
  /** Remote belegter Suchlauf (track_runs) aus dem bereits geladenen Detail. */
  hasRemoteSearchRun?: boolean;
  userId?: string | null;
}

async function ensureHydrated(): Promise<void> {
  if (!useActiveFaehrten.getState().hydrated) await useActiveFaehrten.getState().hydrate();
}

async function loadLocalSnapshot(sessionId: string): Promise<LocalSessionSnapshot | null> {
  const session = await getLocalTrainingSessionById(sessionId).catch(() => null);
  if (!session) return null;
  const [layPoints, markers, searchPoints] = await Promise.all([
    getLayTrackPointsBySession(sessionId).catch(() => []),
    getTrackMarkersBySession(sessionId).catch(() => []),
    getSearchPointsBySession(sessionId).catch(() => []),
  ]);
  return { session, layPoints, markers, searchPointCount: searchPoints.length };
}

/** Nur prüfen (keine Schreibzugriffe) — für die Sichtbarkeit von „Fährte fortsetzen". */
export async function evaluateTrackRecovery(args: TrackRecoveryArgs): Promise<RecoveryDecision> {
  try {
    await ensureHydrated();
    if (!args.dogId) return { ok: false, reason: 'no_dog' };
    const [pending, local] = await Promise.all([
      loadPending(args.dogId).catch(() => null),
      loadLocalSnapshot(args.sessionId),
    ]);
    return decideTrackRecovery({
      registry: useActiveFaehrten.getState().byDog,
      dogId: args.dogId, sessionId: args.sessionId, pending, local,
      userId: args.userId, hasRemoteSearchRun: args.hasRemoteSearchRun, now: Date.now(),
    });
  } catch (e) {
    console.warn('[trackRecovery] evaluate', e);
    return { ok: false, reason: 'unknown_session' };
  }
}

/**
 * Recovery ausführen: ggf. Pending rekonstruieren, Registry reparieren, Ziel-Route
 * liefern. Idempotent: ein zweiter Aufruf findet die Registry bereits korrekt.
 */
export async function applyTrackRecovery(args: TrackRecoveryArgs): Promise<RecoveryDecision> {
  const d = await evaluateTrackRecovery(args);
  if (!d.ok || !args.dogId) return d;
  const dogId = args.dogId;
  if (d.pendingToWrite) await writePendingNow(dogId, d.pendingToWrite);
  if (d.registryPatch) useActiveFaehrten.getState().upsert(dogId, d.registryPatch);
  // Hält der Aufnahme-Store für DIESEN Hund noch eine andere (geschlossene) Session,
  // würde der Liegezeit-Screen sie fälschlich als „bereits geladen" übernehmen.
  const st = useTrackingStore.getState();
  if (st.dogId === dogId && st.currentSessionId !== args.sessionId && !st.isRecording) {
    const p: PendingTrack | null = d.pendingToWrite ?? await loadPending(dogId).catch(() => null);
    if (p && p.sessionId === args.sessionId) st.restorePending(p);
  }
  return d;
}

/**
 * Bewussten Abbruch einer gelegten Fährte dauerhaft lokal vermerken (SQLite,
 * payload_json) — NUR aus den zwei bestätigten Nutzer-Dialogen (`source`). Best-effort,
 * offline, nie werfend — der Abbruch-Flow wird davon nicht blockiert. Fehlt der Hund
 * (Deep-Link ohne dogId), wird er aus der lokalen Session bestimmt. Danach wird ein
 * Registry-Eintrag entfernt, der GENAU zu dieser Session gehört (nie ein fremder).
 * Löscht keine Punkte/Marker/Puffer. Ohne sessionId nichts zu tun.
 */
export async function recordTrackCancelled(
  sessionId: string | null | undefined, dogId: string | null | undefined, source: TrackCancelSource,
): Promise<boolean> {
  if (!sessionId) return false;
  try {
    const dog = dogId ?? (await getLocalTrainingSessionById(sessionId).catch(() => null))?.dog_id ?? null;
    if (!dog) return false;
    const marked = await markLocalTrackCancelled(sessionId, dog, source);
    if (marked) {
      await ensureHydrated();
      if (useActiveFaehrten.getState().get(dog)?.sessionId === sessionId) useActiveFaehrten.getState().remove(dog);
    }
    return marked;
  } catch (e) { console.warn('[trackRecovery] cancel marker', e); return false; }
}

export type ReopenCancelledResult =
  | { ok: true; decision: RecoveryDecision }
  | { ok: false; reason: 'no_session' | 'no_dog' | 'not_cancelled' | 'failed' | RecoveryRejectReason };

/**
 * „Fährte wieder öffnen": bewusste Nutzeraktion für eine abgebrochene Fährte. Entfernt nur den
 * Abbruch-Marker (SQLite) und setzt einen durch den Abbruch geschlossenen EIGENEN Puffer wieder auf
 * 'resting' — erst, nachdem die reine Planung belegt hat, dass die Fährte danach regulär fortsetzbar
 * ist. Keine neue Session, kein Quota-Claim, keine Punkt-/Marker-Änderung, kein Registry-Write (das
 * übernimmt danach „Fährte fortsetzen"). Liefert die neue Recovery-Entscheidung zurück.
 */
export async function reopenCancelledTrack(
  sessionId: string | null | undefined, dogId: string | null | undefined, opts: { hasRemoteSearchRun?: boolean; userId?: string | null } = {},
): Promise<ReopenCancelledResult> {
  if (!sessionId) return { ok: false, reason: 'no_session' };
  try {
    await ensureHydrated();
    const local = await loadLocalSnapshot(sessionId);
    const dog = dogId ?? local?.session.dog_id ?? null;
    if (!dog) return { ok: false, reason: 'no_dog' };
    const pending = await loadPending(dog).catch(() => null);
    const plan = planReopenCancelled({
      registry: useActiveFaehrten.getState().byDog, dogId: dog, sessionId, pending, local,
      userId: opts.userId, hasRemoteSearchRun: opts.hasRemoteSearchRun, now: Date.now(),
    });
    if (!plan.ok) return { ok: false, reason: plan.reason };
    if (!(await clearLocalTrackCancelled(sessionId, dog))) return { ok: false, reason: 'not_cancelled' };
    if (plan.pendingToWrite) {
      await writePendingNow(dog, plan.pendingToWrite);
      const st = useTrackingStore.getState();
      if (st.dogId === dog && st.currentSessionId === sessionId && !st.isRecording) st.restorePending(plan.pendingToWrite);
    }
    return { ok: true, decision: await evaluateTrackRecovery({ sessionId, dogId: dog, hasRemoteSearchRun: opts.hasRemoteSearchRun, userId: opts.userId }) };
  } catch (e) {
    console.warn('[trackRecovery] reopen cancelled', e);
    return { ok: false, reason: 'failed' };
  }
}

export type CloseCancelledResult = { ok: true } | { ok: false; reason: 'no_session' | 'not_found' | 'not_cancelled' | 'failed' };

/**
 * «Abschliessen» einer abgebrochenen Fährte: bewusste Nutzeraktion nach Rückfrage. Die Fährte
 * bleibt im Journal als «abgebrochen» gespeichert (Abbruch-Marker unverändert), zählt aber nicht
 * mehr als offen und wird nicht mehr zum Wiederöffnen angeboten. Schreibt nur den lokalen
 * Abschluss-Zeitpunkt (SQLite, payload_json) und entfernt höchstens einen Registry-Eintrag, der
 * GENAU zu dieser Session gehört. Löscht nichts: kein Puffer, keine Punkte/Marker/Gegenstände,
 * keine Absuche. Keine neue Session, kein Quota-Claim, kein Remote-Write. Offline-fähig.
 */
export async function closeCancelledTrack(
  sessionId: string | null | undefined, dogId: string | null | undefined, userId?: string | null,
): Promise<CloseCancelledResult> {
  if (!sessionId || !dogId) return { ok: false, reason: 'no_session' };
  try {
    const session = await getLocalTrainingSessionById(sessionId);
    if (!session || session.dog_id !== dogId || (userId && session.user_id !== userId)) return { ok: false, reason: 'not_found' };
    if (durableLifecycle(session) !== 'cancelled') return { ok: false, reason: 'not_cancelled' };
    if (!(await closeLocalCancelledTrack(sessionId, dogId))) return { ok: false, reason: 'not_cancelled' };
    await ensureHydrated();
    if (useActiveFaehrten.getState().get(dogId)?.sessionId === sessionId) useActiveFaehrten.getState().remove(dogId);
    return { ok: true };
  } catch (e) {
    console.warn('[trackRecovery] close cancelled', e);
    return { ok: false, reason: 'failed' };
  }
}

export type DiscardSearchResult = { ok: true; target: string } | { ok: false; reason: RecoveryRejectReason | 'failed' };

/**
 * „Absuche verwerfen": NUR den Suchversuch verwerfen und die gelegte Fährte wieder freigeben
 * (resting → /track/liegen). Löscht ausschliesslich die Suchpunkte dieser Session
 * (point_type='search'); Lay-Punkte, Marker, Segmente, Session-ID und Hund bleiben. Kein
 * 'cancelled', kein dauerhafter Marker, keine neue Session, kein Quota-Claim. Eine fremde
 * offene Fährte desselben Hundes wird nie berührt. Offline-fähig.
 */
export async function discardSearchAttempt(sessionId: string | null | undefined, dogId: string | null | undefined, opts: { hasRemoteSearchRun?: boolean; userId?: string | null; assertScope?: () => void } = {}): Promise<DiscardSearchResult> {
  try {
    if (!sessionId) return { ok: false, reason: 'no_session' };
    if (!dogId) return { ok: false, reason: 'no_dog' };
    opts.assertScope?.();
    await ensureHydrated();
    opts.assertScope?.();
    const [pending, local] = await Promise.all([loadPending(dogId).catch(() => null), loadLocalSnapshot(sessionId)]);
    opts.assertScope?.();
    const d = decideSearchDiscard({
      registry: useActiveFaehrten.getState().byDog, dogId, sessionId, pending, local,
      hasRemoteSearchRun: opts.hasRemoteSearchRun, userId: opts.userId, now: Date.now(),
    });
    if (!d.ok) return d;
    if (opts.assertScope) await discardSearchBuffer(sessionId, opts.assertScope);
    else await discardSearchBuffer(sessionId);
    opts.assertScope?.();
    const archiveAttemptId = typeof pending?.searchStartedAt === 'number' && Number.isFinite(pending.searchStartedAt) ? String(pending.searchStartedAt) : undefined;
    if (archiveAttemptId) await deleteSearchPointsBySession(sessionId, opts.assertScope, archiveAttemptId);
    else if (opts.assertScope) await deleteSearchPointsBySession(sessionId, opts.assertScope);
    else await deleteSearchPointsBySession(sessionId);   // nur point_type='search'
    opts.assertScope?.();
    await writePendingNow(dogId, d.pending);
    opts.assertScope?.();
    const reg = useActiveFaehrten.getState().get(dogId);
    if (reg?.sessionId === sessionId) useActiveFaehrten.getState().remove(dogId);   // alten Such-Eintrag ersetzen
    useActiveFaehrten.getState().upsert(dogId, d.registryPatch);
    const st = useTrackingStore.getState();
    if (st.dogId === dogId && !st.isRecording && (st.currentSessionId === sessionId || st.currentSessionId == null)) {
      st.restorePending(d.pending);
      st.clearSearchSession();
    }
    return { ok: true, target: d.target };
  } catch (e) {
    console.warn('[trackRecovery] discard search', e);
    return { ok: false, reason: 'failed' };
  }
}

export type CompleteWithoutAppResult = { ok: true } | { ok: false; reason: 'no_session' | 'not_found' | 'failed' };

/**
 * „Ohne App abgeschlossen": die Fährte wurde ohne ANYVO abgesucht. Setzt den dauerhaften
 * lokalen Lifecycle-Marker 'completed_without_app' (offline, payload_json, gemerged) und
 * räumt danach NUR die offenen Zustände DIESER Session auf (Registry-Eintrag, Pending-
 * Puffer, ggf. Aufnahme-Store + Liegezeit-Anzeige). Erzeugt keinen Suchlauf, keine
 * Suchpunkte, keinen Score, kein End-/Voice-Event. Journal-Session, Karte, Punkte,
 * Marker und Bewertung bleiben. Idempotent. Ohne erfolgreichen Marker wird nichts
 * aufgeräumt (sonst könnte die Recovery die Fährte später wieder anbieten).
 */
export async function completeTrackWithoutApp(sessionId: string | null | undefined, dogId: string | null | undefined, userId?: string | null): Promise<CompleteWithoutAppResult> {
  if (!sessionId || !dogId) return { ok: false, reason: 'no_session' };
  try {
    if (userId && (await getLocalTrainingSessionById(sessionId))?.user_id !== userId) return { ok: false, reason: 'not_found' };
    const marked = await setLocalTrackLifecycle(sessionId, dogId, 'completed_without_app');
    if (!marked) return { ok: false, reason: 'not_found' };
    await ensureHydrated();
    if (useActiveFaehrten.getState().get(dogId)?.sessionId === sessionId) useActiveFaehrten.getState().remove(dogId);
    const pending = await loadPending(dogId).catch(() => null);
    if (pending?.sessionId === sessionId) await clearPending(dogId);
    const st = useTrackingStore.getState();
    if (st.dogId === dogId && st.currentSessionId === sessionId && !st.isRecording) {
      st.reset();   // leert nur diesen (bereits geräumten) Hunde-Slot
      void endLiegezeitNotification({ dogId, sessionId }).catch(() => {});
    }
    void cancelLayReminder(dogId, sessionId);   // Liegezeit-Erinnerung DIESER Fährte (best-effort)
    return { ok: true };
  } catch (e) {
    console.warn('[trackRecovery] complete without app', e);
    return { ok: false, reason: 'failed' };
  }
}

/** Sessions der Puffer mit dauerhaftem lokalem Lifecycle-Abschluss (Abbruch / ohne App). */
async function mantrailSessionIds(ids: readonly (string | null)[]): Promise<Set<string>> {
  const own = ids.filter((id): id is string => !!id);
  if (own.length === 0) return new Set();
  const rows = await Promise.all(own.map(id => getLocalTrainingSessionById(id).catch(() => null)));
  return new Set(own.filter((_, i) => rows[i]?.type === 'mantrail'));
}

async function closedSessionIds(pendings: readonly PendingTrack[]): Promise<Set<string>> {
  const ids = pendings.map(p => p.sessionId).filter((id): id is string => !!id);
  const rows = await Promise.all(ids.map(id => getLocalTrainingSessionById(id).catch(() => null)));
  return new Set(ids.filter((_, i) => durableLifecycle(rows[i]) != null));
}

/**
 * Selbstheilung: offene, liegende Pending-Puffer ohne Registry-Eintrag wieder
 * registrieren — AUSSCHLIESSLICH für Hunde des angemeldeten Nutzers
 * (`currentUserDogIds`, aus dem bestehenden useDogs()). Öffnet nichts automatisch.
 */
export async function healActiveFaehrtenFromPending(currentUserDogIds: readonly string[]): Promise<number> {
  try {
    if (currentUserDogIds.length === 0) return 0;
    await ensureHydrated();
    const allowed = new Set(currentUserDogIds);
    // Fremde Slots (anderer/alter Account auf demselben Gerät) werden gar nicht erst geladen.
    const ids = (await listPendingDogIds()).filter(id => allowed.has(id));
    const pendings = (await Promise.all(ids.map(id => loadPending(id).catch(() => null))))
      .filter((p): p is PendingTrack => !!p);
    const closed = await closedSessionIds(pendings);
    const patches = selfHealPatches(useActiveFaehrten.getState().byDog, pendings, Date.now(), currentUserDogIds, closed);
    // Mantrailing (Spec 02): ein liegender Trail wird mit seiner Art registriert, damit er
    // nie im IGP-Ablauf (Liegezeit/Absuche) geöffnet wird.
    const mantrails = await mantrailSessionIds(patches.map(p => p.patch.sessionId ?? null));
    for (const { dogId, patch } of patches) useActiveFaehrten.getState().upsert(dogId,
      patch.sessionId && mantrails.has(patch.sessionId) ? { ...patch, kind: 'mantrail' } : patch);
    return patches.length;
  } catch (e) {
    console.warn('[trackRecovery] self-heal', e);
    return 0;
  }
}

/** Explicit lay resume: validate identity, recover missing local tails, then arm on user action. */
export async function loadLayRecovery(args: TrackRecoveryArgs): Promise<{ pending: PendingTrack; startedAt: string } | null> {
  const decision = await evaluateTrackRecovery(args);
  if (!decision.ok || decision.mode !== 'laying' || !decision.pendingToWrite) return null;
  const st = useTrackingStore.getState();
  if (st.isRunningTrack || (st.isRecording && (st.dogId !== args.dogId || getLaySessionStatus(args.sessionId) === 'active'))) return null;
  const local = await getLocalTrainingSessionById(args.sessionId);
  if (!local || local.user_id !== args.userId || local.dog_id !== args.dogId || local.status !== 'active' || local.ended_at || !local.started_at || !Number.isFinite(Date.parse(local.started_at))) return null;
  const [points, markers] = await Promise.all([getLayTrackPointsBySession(args.sessionId), getTrackMarkersBySession(args.sessionId)]);
  const merged = mergeLayRecovery(decision.pendingToWrite, points, markers);
  if (!merged) return null;
  // Restore only missing persisted tails. Retry reads both sources again; original rows remain untouched.
  await createLocalTrackPointsBatch(args.sessionId, merged.pointsToPersist.map(p => ({ latitude: p.lat, longitude: p.lng,
    accuracy: p.accuracy, altitude: p.altitude, speed: p.speed, heading: p.heading, timestamp: new Date(p.t).toISOString(),
    breakBefore: p.breakBefore, measuredDistanceM: p.measuredDistanceM })));
  for (const m of merged.markersToPersist) await createLocalTrackMarker(args.sessionId, {
    marker_type: m.type, material: m.material, angle_kind: m.angleKind, latitude: m.lat, longitude: m.lng,
    accuracy: m.accuracy, distance_from_start: m.distance_from_start, note: m.note,
    sourceMarkerId: m.id, recordedAtMs: m.t, geometryDirection: m.geometryDirection, geometrySharpness: m.geometrySharpness, geometrySource: m.geometrySource,
  });
  return { pending: merged.pending, startedAt: local.started_at };
}
