import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import {
  applyTrackRecovery, closeCancelledTrack, completeTrackWithoutApp, discardSearchAttempt, evaluateTrackRecovery, reopenCancelledTrack,
} from '@/features/tracking/services/trackRecoveryService';
import { canCompleteWithoutApp, isClosedCancelled, type RecoveryDecision } from '@/features/tracking/store/trackRecovery';
import { isQaDiagnosticsEnabled } from '@/features/tracking/utils/qaDiagnosticsMode';
import { useT } from '@/i18n';

// Kundentexte aus i18n (track.continuation.*); interne Recovery-Codes sind keine Statushinweise.
const K = 'track.continuation.' as const;

// Buttons bewusst mit STATISCHEN Styles (TouchableOpacity statt Style-Funktion): unter der
// NativeWind-v4-Interop (jsxImportSource) wird eine Style-Funktion nicht zuverlässig angewendet —
// dann fehlte der Mint-Hintergrund und Icon/Text (C.trackBg) wirkten schwarz.

const pad2 = (n: number) => String(n).padStart(2, '0');
/** „04.10.2026, 16:06" (lokale Zeit) — keine rohe ISO-Zeit in der Diagnose. */
export function formatDiagnosticsTime(iso: string | null | undefined): string {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return 'unbekannt';
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}, ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

const SOURCE_LABEL: Record<string, string> = {
  resting_abort: 'Liegezeit endgültig abgebrochen',
  lay_conflict: 'Beim Legen ersetzt (Konfliktdialog)',
};
/** Kundendatum «27.11.2026» (lokale Zeit) eines Abbruchs; ohne gültigen Zeitpunkt null. */
export function cancelledDateLabel(iso: string | null | undefined): string | null {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}`;
}

/** Kunden-Grund eines Abbruchs (i18n-Key-Suffix) — Altbestand ohne Quelle → kein Grund. */
export function cancelledReasonKey(source: string | null | undefined): 'cancelReasonResting' | 'cancelReasonConflict' | null {
  if (source === 'resting_abort') return 'cancelReasonResting';
  if (source === 'lay_conflict') return 'cancelReasonConflict';
  return null;
}

/** Menschenlesbare interne Diagnose einer abgebrochenen Fährte (nur QA-Modus/interne Tester). */
export function cancelledDiagnosticsLines(d: RecoveryDecision): string[] {
  if (d.ok) return [];
  const src = d.detail?.lifecycleSource ?? null;
  return [
    `Status: ${d.reason === 'cancelled' ? 'Abgebrochen' : d.reason}`,
    `Quelle: ${src ? (SOURCE_LABEL[src] ?? src) : 'Altbestand / unbekannt'}`,
    `Zeitpunkt: ${formatDiagnosticsTime(d.detail?.lifecycleAt)}`,
  ];
}

/**
 * Recovery-Karte der Auswertung (direkt unter dem Header), ausschliesslich aus der
 * Recovery-Entscheidung abgeleitet (unabhängig vom Analyse-Zustand):
 *  • resting   → primär „Fährte fortsetzen" (Mint), sekundär „Ohne App abgeschlossen",
 *  • searching → primär „Absuche fortsetzen" (bestehende Search-Recovery), sekundär „Ohne App abgeschlossen",
 *  • begonnene, nicht fortsetzbare Absuche (search_started) → „Unvollständige Absuche erkannt" mit
 *    „Absuche verwerfen und Fährte wieder freigeben" oder „Ohne App abgeschlossen" (keine Auto-Entscheidung),
 *  • sonst keine Karte, auch bei aktiviertem QA-Diagnosemodus.
 * Keine neue Session, kein Quota-Claim, kein erfundener Suchlauf.
 */
/** QA-Zeile: Grund + (bei dauerhaftem Abschluss) wodurch/wann — z. B. „Recovery: cancelled · resting_abort · 2026-…". */
export function recoveryReasonLine(d: RecoveryDecision): string {
  if (d.ok) return 'Recovery: ok';
  const parts = [`Recovery: ${d.reason}`];
  if (d.detail) {
    parts.push(d.detail.lifecycleSource ?? 'source=unbekannt (Altbestand)');
    if (d.detail.lifecycleAt) parts.push(d.detail.lifecycleAt);
  }
  return parts.join(' · ');
}

export function TrackResumeCta({ sessionId, dogId, hasRemoteSearchRun, userId, showUnavailable = false, onVisibleChange, onClosed }: {
  userId?: string | null;
  showUnavailable?: boolean;
  sessionId: string; dogId: string | null | undefined; hasRemoteSearchRun: boolean;
  onVisibleChange?: (visible: boolean) => void;
  /** Abgebrochene Fährte wurde «abgeschlossen» (z. B. Hundeprofil-Liste neu laden). */
  onClosed?: () => void;
}) {
  const router = useRouter();
  const { t } = useT();
  const tx = (k: string) => t(`${K}${k}` as never);
  const TITLE = tx('resume');
  const SUBTITLE = tx('resumeHint');
  const SEARCH_TITLE = tx('searchResume');
  const SEARCH_SUBTITLE = tx('searchResumeHint');
  const REOPEN_TITLE = tx('reopen');
  const DISCARD_TITLE = tx('discard');
  const DONE_TITLE = tx('done');
  const DONE_HINT = tx('doneHint');
  const [decision, setDecision] = useState<RecoveryDecision | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState<null | 'resume' | 'complete' | 'discard' | 'reopen' | 'close'>(null);
  const actionLock = useRef(false);
  const generation = useRef(0);
  const [diagOpen, setDiagOpen] = useState(false);   // interne Diagnosedetails (nur QA-Modus), standardmässig zu

  // Andere Fährte/anderer Kontext: Anzeigezustand schon beim Rendern zurücksetzen (React-Muster
  // «State bei Prop-Wechsel anpassen»), damit nie die Entscheidung der vorherigen Fährte sichtbar ist.
  const [shownFor, setShownFor] = useState({ sessionId, dogId, hasRemoteSearchRun, userId });
  if (shownFor.sessionId !== sessionId || shownFor.dogId !== dogId
    || shownFor.hasRemoteSearchRun !== hasRemoteSearchRun || shownFor.userId !== userId) {
    setShownFor({ sessionId, dogId, hasRemoteSearchRun, userId });
    setBusy(null);
    setDecision(null);
    setDone(false);
  }

  useEffect(() => {
    let alive = true;
    const token = ++generation.current;
    actionLock.current = false;
    evaluateTrackRecovery({ sessionId, dogId, hasRemoteSearchRun, ...(userId ? { userId } : {}) })
      .then(d => { if (alive) setDecision(d); })
      .catch(() => {});
    return () => { alive = false; generation.current = token + 1; };
  }, [sessionId, dogId, hasRemoteSearchRun, userId]);

  const canResume = !done && !!decision?.ok;
  const searching = !!decision?.ok && decision.mode === 'searching';
  const incomplete = !done && !!decision && !decision.ok && decision.reason === 'search_started';
  const canClose = !done && !!decision && canCompleteWithoutApp(decision);
  // Bewusst abgebrochene Fährte: kein Sackgassen-„cancelled", sondern ausdrückliches Wiederöffnen.
  // Bewusst «abgeschlossen»: bleibt abgebrochen gespeichert, aber keine Karte mehr.
  const closed = isClosedCancelled(decision);
  const cancelled = !done && !closed && !!decision && !decision.ok && decision.reason === 'cancelled';
  const visible = canResume || canClose || cancelled;
  useEffect(() => { onVisibleChange?.(visible); }, [visible, onVisibleChange]);

  if (!visible) {
    if (showUnavailable && !done && !closed && decision && !decision.ok) {
      return <View style={s.card} testID="track-recovery-unavailable"><Text style={s.cardText}>{t('track.profile.unavailable')}</Text></View>;
    }
    // Eine abgelehnte Wiederaufnahme ist kein Fehler der Auswertung.
    // Auch Tester sehen hier nur handlungsrelevante, verständliche Hinweise.
    return null;
  }

  const onResume = async () => {
    if (actionLock.current) return;
    actionLock.current = true; const token = generation.current;
    setBusy('resume');
    try {
      const d = await applyTrackRecovery({ sessionId, dogId, hasRemoteSearchRun, ...(userId ? { userId } : {}) });
      if (token !== generation.current) return;
      if (d.ok) router.push(d.target as never);
      else {
        setDecision(d);
        Alert.alert(TITLE, tx('resumeFailed'));
      }
    } catch { if (token === generation.current) Alert.alert(TITLE, tx('resumeFailed')); }
    finally { if (token === generation.current) { actionLock.current = false; setBusy(null); } }
  };

  const onReopen = async () => {
    if (actionLock.current) return;
    actionLock.current = true; const token = generation.current;
    setBusy('reopen');
    try {
      // NEWBIE: Hat der Abbruch das Monatskontingent zurückgegeben, bucht Wiederöffnen erneut
      // (idempotent auf die Fährten-ID; Premium ohne Verbrauch). Nur ein klares «Limit erreicht»
      // sperrt; ohne Netz bleibt Wiederöffnen wie bisher möglich. Fährten ohne Rückgabe öffnen ohne Buchung.
      // Erst bei Bedarf laden: die Karte bleibt frei von der Supabase-Initialisierung.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const q = require('@/services/quotaService') as typeof import('@/services/quotaService');
      if (await q.wasTrackReleased(sessionId)) {
        const quota = await q.claimNewbieQuota('track', sessionId);
        if (token !== generation.current) return;
        if (quota.status === 'exceeded') {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { handleQuotaBlock } = require('@/features/subscription/quotaUx') as typeof import('@/features/subscription/quotaUx');
          handleQuotaBlock({ code: 'quota_exceeded' }, 'track', t, () => router.push('/premium' as never));
          return;
        }
        if (quota.status === 'ok') void q.forgetReleasedTrack(sessionId);
      }
      const r = await reopenCancelledTrack(sessionId, dogId, { hasRemoteSearchRun, ...(userId ? { userId } : {}) });
      if (token !== generation.current) return;
      if (r.ok) setDecision(r.decision);   // → normale Karte mit „Fährte fortsetzen"
      else Alert.alert(REOPEN_TITLE, tx('reopenFailed'));
    } catch { if (token === generation.current) Alert.alert(REOPEN_TITLE, tx('reopenFailed')); }
    finally { if (token === generation.current) { actionLock.current = false; setBusy(null); } }
  };

  const closeNow = async () => {
    if (actionLock.current) return;
    actionLock.current = true; const token = generation.current;
    setBusy('close');
    try {
      const r = await closeCancelledTrack(sessionId, dogId, userId ?? null);
      if (token !== generation.current) return;
      if (r.ok) {
        // Neu bewerten (statt lokal annehmen): die Karte verschwindet nur bei belegtem Abschluss.
        const d = await evaluateTrackRecovery({ sessionId, dogId, hasRemoteSearchRun, ...(userId ? { userId } : {}) });
        if (token !== generation.current) return;
        setDecision(d);
        onClosed?.();
      } else Alert.alert(tx('closeConfirmTitle'), tx('closeFailed'));
    } catch { if (token === generation.current) Alert.alert(tx('closeConfirmTitle'), tx('closeFailed')); }
    finally { if (token === generation.current) { actionLock.current = false; setBusy(null); } }
  };

  const onCloseCancelled = () => {
    if (busy) return;
    const confirmation = generation.current;
    Alert.alert(tx('closeConfirmTitle'), tx('closeConfirmText'), [
      { text: tx('back'), style: 'cancel' },
      { text: tx('close'), onPress: () => { if (confirmation === generation.current) void closeNow(); } },
    ]);
  };

  const completeNow = async () => {
    if (actionLock.current) return;
    actionLock.current = true; const token = generation.current;
    setBusy('complete');
    try {
      const r = await (userId ? completeTrackWithoutApp(sessionId, dogId, userId) : completeTrackWithoutApp(sessionId, dogId));
      if (token !== generation.current) return;
      if (r.ok) setDone(true);
      else Alert.alert(DONE_TITLE, tx('completeFailed'));
    } catch { if (token === generation.current) Alert.alert(DONE_TITLE, tx('completeFailed')); }
    finally { if (token === generation.current) { actionLock.current = false; setBusy(null); } }
  };

  const discardNow = async () => {
    if (actionLock.current) return;
    actionLock.current = true; const token = generation.current;
    setBusy('discard');
    try {
      const r = await discardSearchAttempt(sessionId, dogId, { hasRemoteSearchRun, ...(userId ? { userId } : {}) });
      if (token !== generation.current) return;
      if (r.ok) router.push(r.target as never);
      else Alert.alert(DISCARD_TITLE, tx('discardFailed'));
    } catch { if (token === generation.current) Alert.alert(DISCARD_TITLE, tx('discardFailed')); }
    finally { if (token === generation.current) { actionLock.current = false; setBusy(null); } }
  };

  const onDiscard = () => {
    if (busy) return;
    const confirmation = generation.current;
    Alert.alert(tx('discardConfirmTitle'), tx('discardConfirmText'), [
      { text: tx('cancel'), style: 'cancel' },
      { text: tx('discardConfirm'), style: 'destructive', onPress: () => { if (confirmation === generation.current) void discardNow(); } },
    ]);
  };

  const onComplete = () => {
    if (busy) return;
    const confirmation = generation.current;
    Alert.alert(tx('completeConfirmTitle'), tx('completeConfirmText'), [
      { text: tx('cancel'), style: 'cancel' },
      { text: tx('completeConfirm'), style: 'destructive', onPress: () => { if (confirmation === generation.current) void completeNow(); } },
    ]);
  };

  if (cancelled && decision && !decision.ok) {
    // Kompakte Karte (freigegebenes Mockup 2026-12-02): Datum · Grund, «Wieder öffnen» und
    // «Abschliessen» nebeneinander, interne Diagnose dezent und zugeklappt.
    const date = cancelledDateLabel(decision.detail?.lifecycleAt);
    const reasonKey = cancelledReasonKey(decision.detail?.lifecycleSource);
    const subtitle = [date, reasonKey ? tx(reasonKey) : null].filter(Boolean).join(' · ');
    return (
      <View style={[s.card, s.compact]} testID="track-recovery-card">
        <View style={s.compactHead}>
          <View style={s.compactIcon}><Ionicons name="pause" size={16} color={C.trackWarning} /></View>
          <View style={{ flex: 1 }}>
            <Text style={s.compactTitle}>{tx('cancelledTitle')}</Text>
            {subtitle ? <Text style={s.compactSub} testID="track-cancelled-subtitle">{subtitle}</Text> : null}
          </View>
        </View>
        <View style={s.compactBtns}>
          <TouchableOpacity
            onPress={onReopen}
            disabled={!!busy}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel={REOPEN_TITLE}
            accessibilityState={{ disabled: !!busy, busy: busy === 'reopen' }}
            style={s.compactSecondary}
            testID="track-reopen-cancelled"
          >
            {busy === 'reopen'
              ? <ActivityIndicator size="small" color={C.trackText} />
              : <Ionicons name="refresh" size={17} color={C.trackText} />}
            <Text style={s.compactSecondaryText}>{tx('reopenShort')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={onCloseCancelled}
            disabled={!!busy}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={tx('close')}
            accessibilityState={{ disabled: !!busy, busy: busy === 'close' }}
            style={s.compactPrimary}
            testID="track-close-cancelled"
          >
            {busy === 'close'
              ? <ActivityIndicator size="small" color={C.trackBg} />
              : <Ionicons name="checkmark" size={17} color={C.trackBg} />}
            <Text style={s.compactPrimaryText}>{tx('close')}</Text>
          </TouchableOpacity>
        </View>
        {/* Interne Diagnose nur für Tester (QA-Modus ist nur über die interne Diagnose erreichbar):
            dezent, zugeklappt, menschenlesbar — nie als Teil der Kunden-Karte sichtbar. */}
        {isQaDiagnosticsEnabled() && (
          <View style={s.diagWrap}>
            <TouchableOpacity
              onPress={() => setDiagOpen(v => !v)}
              accessibilityRole="button"
              accessibilityLabel="Diagnosedetails"
              style={s.diagToggle}
              testID="track-recovery-diag-toggle"
            >
              <Ionicons name={diagOpen ? 'chevron-up' : 'chevron-forward'} size={14} color={C.trackTextMut} />
              <Text style={s.diagToggleText}>Diagnosedetails</Text>
            </TouchableOpacity>
            {diagOpen && (
              <View testID="track-recovery-diag">
                {cancelledDiagnosticsLines(decision).map(line => <Text key={line} style={s.diagLine}>{line}</Text>)}
              </View>
            )}
          </View>
        )}
      </View>
    );
  }

  return (
    <View style={s.card} testID="track-recovery-card">
      <View style={s.head}>
        <Ionicons name="hourglass-outline" size={18} color={C.trackPrimary} />
        <Text style={s.cardTitle}>{tx(incomplete ? 'cardTitleIncomplete' : searching ? 'cardTitleSearch' : 'cardTitle')}</Text>
      </View>
      <Text style={s.cardText}>{tx(incomplete ? 'cardTextIncomplete' : searching ? 'cardTextSearch' : 'cardTextResume')}</Text>

      {canResume && (
        <TouchableOpacity
          onPress={onResume}
          activeOpacity={0.85}
          disabled={!!busy}
          accessibilityRole="button"
          accessibilityLabel={searching ? SEARCH_TITLE : TITLE}
          accessibilityHint={searching ? SEARCH_SUBTITLE : SUBTITLE}
          accessibilityState={{ disabled: !!busy, busy: busy === 'resume' }}
          style={s.primary}
          testID="track-resume-cta"
        >
          {busy === 'resume'
            ? <ActivityIndicator size="small" color={C.trackBg} />
            : <Ionicons name="play" size={20} color={C.trackBg} />}
          <Text style={s.primaryText}>{searching ? SEARCH_TITLE : TITLE}</Text>
        </TouchableOpacity>
      )}

      {incomplete && (
        <TouchableOpacity
          onPress={onDiscard}
          activeOpacity={0.75}
          disabled={!!busy}
          accessibilityRole="button"
          accessibilityLabel={DISCARD_TITLE}
          accessibilityState={{ disabled: !!busy, busy: busy === 'discard' }}
          style={s.secondary}
          testID="track-discard-search"
        >
          {busy === 'discard'
            ? <ActivityIndicator size="small" color={C.trackText} />
            : <Ionicons name="refresh-outline" size={19} color={C.trackText} />}
          <Text style={s.secondaryText}>{DISCARD_TITLE}</Text>
        </TouchableOpacity>
      )}

      {canClose && (<>
      <TouchableOpacity
        onPress={onComplete}
        activeOpacity={0.75}
        disabled={!!busy}
        accessibilityRole="button"
        accessibilityLabel={DONE_TITLE}
        accessibilityHint={DONE_HINT}
        accessibilityState={{ disabled: !!busy, busy: busy === 'complete' }}
        style={s.secondary}
        testID="track-complete-without-app"
      >
        {busy === 'complete'
          ? <ActivityIndicator size="small" color={C.trackText} />
          : <Ionicons name="checkmark-done-outline" size={19} color={C.trackText} />}
        <Text style={s.secondaryText}>{DONE_TITLE}</Text>
      </TouchableOpacity>
      <Text style={s.hint}>{DONE_HINT}</Text>
      </>)}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    marginBottom: 16, padding: 18, gap: 12, borderRadius: 20,
    backgroundColor: C.trackCard, borderWidth: 1, borderColor: C.trackPrimary + '55',
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitle: { color: C.trackText, fontSize: 17, fontWeight: '800' },
  cardText: { color: C.trackTextSec, fontSize: 13, lineHeight: 19 },
  primary: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
    minHeight: 60, borderRadius: 18, backgroundColor: C.trackPrimary,
  },
  primaryText: { color: C.trackBg, fontSize: 17, fontWeight: '900' },
  secondary: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
    minHeight: 54, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1.5, borderColor: C.trackText + '55',
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  secondaryText: { color: C.trackText, fontSize: 15, fontWeight: '800', flexShrink: 1, textAlign: 'center' },
  hint: { color: C.trackTextSec, fontSize: 12, lineHeight: 17, textAlign: 'center' },
  compact: { padding: 14, gap: 12, borderRadius: 18, borderColor: C.trackBorder },
  compactHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  compactIcon: {
    width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
    backgroundColor: C.trackWarning + '24',
  },
  compactTitle: { color: C.trackText, fontSize: 15, fontWeight: '900' },
  compactSub: { color: C.trackTextSec, fontSize: 12.5, marginTop: 2 },
  compactBtns: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  compactSecondary: {
    flexGrow: 1, flexBasis: 130, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    minHeight: 44, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: C.trackBorder,
    backgroundColor: C.trackCardAlt,
  },
  compactSecondaryText: { color: C.trackText, fontSize: 14, fontWeight: '800', flexShrink: 1, textAlign: 'center' },
  compactPrimary: {
    flexGrow: 1, flexBasis: 130, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    minHeight: 44, paddingHorizontal: 12, borderRadius: 14, backgroundColor: C.trackPrimary,
  },
  compactPrimaryText: { color: C.trackBg, fontSize: 14, fontWeight: '800', flexShrink: 1, textAlign: 'center' },
  diagWrap: { gap: 4 },
  diagToggle: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', minHeight: 32, paddingVertical: 4 },
  diagToggleText: { color: C.trackTextMut, fontSize: 12, fontWeight: '700' },
  diagLine: { color: C.trackTextSec, fontSize: 12, lineHeight: 17 },
});
