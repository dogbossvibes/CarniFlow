// Bildschirm «Meine Daten herunterladen» (App und Browser-Planer).
// Ablauf: Übersicht → zusammenstellen (Fortschritt, abbrechbar) → speichern/teilen bzw. Download.
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { ContactScreenHeader } from '@/features/contacts/ContactScreenHeader';
import { loadHomeZones } from '@/features/home-zone/store';
import { useSession } from '@/hooks/useSession';
import { supabase } from '@/lib/supabase';
import { buildDataExport, exportRootName, ExportCancelled, type ExportProgress, type ExportSummary } from './build';
import { createTarget, listOwnFiles, openStorageFile, pruneOldExports, readLocal, shareExport, SHARE_KIND } from './exportPlatform';
import { DATA_EXPORT_NS } from './i18n';
import { cooldownUntil, markExportFinished } from './cooldown';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

const KEEP_AWAKE_TAG = 'anyvo-data-export';
type State =
  | { kind: 'intro' }
  | { kind: 'working'; progress: ExportProgress | null }
  | { kind: 'done'; uri: string; summary: ExportSummary }
  | { kind: 'error'; message: string };

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default function DataExportScreen() {
  const { t, i18n } = useTranslation(DATA_EXPORT_NS);
  const { user } = useSession();
  const [state, setState] = useState<State>({ kind: 'intro' });
  const [zoneCount, setZoneCount] = useState<number | null>(null);
  const [applyHomeZone, setApplyHomeZone] = useState(true);
  const [blockedUntil, setBlockedUntil] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    loadHomeZones().then(z => { if (alive.current) setZoneCount(z.length); }).catch(() => { if (alive.current) setZoneCount(0); });
    cooldownUntil().then(until => { if (alive.current) setBlockedUntil(until); }).catch(() => undefined);
    return () => { alive.current = false; abort.current?.abort(); deactivateKeepAwake(KEEP_AWAKE_TAG); };
  }, []);

  const announce = (text: string) => AccessibilityInfo.announceForAccessibility(text);

  const start = async () => {
    if (!user?.id) { setState({ kind: 'error', message: t('notSignedIn') }); return; }
    const until = await cooldownUntil().catch(() => null);
    if (until) { setBlockedUntil(until); return; }
    const controller = new AbortController();
    abort.current = controller;
    setState({ kind: 'working', progress: null });
    announce(t('working'));
    await activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);
    const now = new Date();
    // Ziel-Datei erst im try anlegen: Wirft die Datei-Funktion des Geräts, zeigt der
    // Bildschirm den Fehler, statt auf «wird erstellt» stehen zu bleiben.
    let target: ReturnType<typeof createTarget> | null = null;
    try {
      pruneOldExports();
      target = createTarget(exportRootName(now));
      // Heimzone frisch lesen; ein Lesefehler bricht ab, statt ungeschützt zu exportieren.
      const zones = await loadHomeZones();
      const summary = await buildDataExport({
        client: supabase, userId: user.id, email: user.email ?? null, locale: i18n.language,
        t: (key, vars) => String(t(key as never, vars as never)),
        zones, applyHomeZone, sink: target.sink,
        openFile: openStorageFile,
        listOwnFiles: () => listOwnFiles(user.id),
        local: () => readLocal(user.id),
        now, signal: controller.signal,
        onProgress: p => { if (alive.current) setState({ kind: 'working', progress: p }); },
      });
      const uri = await target.finish();
      pruneOldExports();
      await markExportFinished().catch(() => undefined);
      if (!alive.current) return;
      setState({ kind: 'done', uri, summary });
      announce(t('doneTitle'));
      if (SHARE_KIND === 'download') await shareExport(uri, t('title'));
    } catch (error) {
      try { target?.abort(); } catch { /* Aufräumen darf den Fehlerhinweis nicht verhindern */ }
      if (!alive.current) return;
      const message = error instanceof ExportCancelled ? t('cancelled') : t('failed');
      setState({ kind: 'error', message });
      announce(message);
    } finally {
      deactivateKeepAwake(KEEP_AWAKE_TAG);
      abort.current = null;
    }
  };

  const share = async (uri: string) => {
    try { await shareExport(uri, t('title')); }
    catch { if (alive.current) announce(t('shareFailed')); }
  };

  const progressText = (p: ExportProgress | null) => {
    if (!p) return t('working');
    const vars = { done: p.done, total: p.total };
    return p.phase === 'data' ? t('phaseData', vars) : p.phase === 'tracks' ? t('phaseTracks', vars)
      : p.phase === 'files' ? t('phaseFiles', vars) : t('phaseFinish');
  };
  // Gewichtung: Daten 30 %, Fährten 10 %, Dateien 55 %, Übersicht 5 %.
  const percent = (p: ExportProgress | null) => {
    if (!p) return 0;
    const f = p.total ? p.done / p.total : 1;
    const base = { data: 0, tracks: 30, files: 40, finish: 95 }[p.phase];
    const span = { data: 30, tracks: 10, files: 55, finish: 5 }[p.phase];
    return Math.min(100, Math.round(base + f * span));
  };

  const cooldownText = blockedUntil
    ? t('cooldown', { time: new Date(blockedUntil).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' }) })
    : null;

  const included = ['inclAccount', 'inclDogs', 'inclTrainings', 'inclHealth', 'inclExams', 'inclGroups', 'inclFiles',
    ...(Platform.OS === 'web' ? [] : ['inclLocal'])] as const;

  return (
    <View style={s.root}>
      <SafeAreaView edges={STACK_SCREEN_EDGES} style={s.flex}>
        <ContactScreenHeader title={t('title')} subtitle={state.kind === 'working' ? t('working') : t('subtitle')} />
        <ScrollView contentContainerStyle={s.content}>
          {state.kind === 'intro' || state.kind === 'error' ? (
            <>
              {state.kind === 'error' ? <Text style={s.notice} accessibilityRole="alert">{state.message}</Text> : null}
              <View style={s.card}>
                <Text style={s.cardTitle} accessibilityRole="header">{t('includedTitle')}</Text>
                {included.map(key => (
                  <View key={key} style={s.item}>
                    <Ionicons name="checkmark" size={18} color={C.trackPrimary} accessible={false} />
                    <Text style={s.itemText}>{t(key)}</Text>
                  </View>
                ))}
              </View>
              <View style={s.card}>
                <Text style={s.cardTitle} accessibilityRole="header">{t('notIncludedTitle')}</Text>
                <Text style={s.hint}>{t('notIncluded')}</Text>
              </View>
              <View style={s.card}>
                {zoneCount ? (
                  <View style={s.switchRow}>
                    <View style={s.flex}>
                      <Text style={s.cardTitle}>{t('homeZoneTitle')}</Text>
                      <Text style={s.hint}>{t('homeZoneBody')}</Text>
                    </View>
                    <Switch value={applyHomeZone} onValueChange={setApplyHomeZone} accessibilityLabel={t('homeZoneTitle')}
                      trackColor={{ false: C.trackBorder, true: C.trackPrimary }} />
                  </View>
                ) : <Text style={s.hint}>{t('homeZoneNone')}</Text>}
              </View>
              <Text style={[s.hint, s.center]}>{t('sizeHint')}</Text>
              {cooldownText ? <Text style={[s.hint, s.center]} accessibilityRole="alert">{cooldownText}</Text> : null}
              <AnyvoButton label={t('start')} icon="download-outline" disabled={zoneCount === null || !!blockedUntil}
                onPress={() => { void start(); }} />
            </>
          ) : null}

          {state.kind === 'working' ? (
            <>
              <View style={s.card} accessible accessibilityLabel={`${percent(state.progress)} %. ${progressText(state.progress)}`}>
                <Text style={s.big}>{percent(state.progress)} %</Text>
                <View style={s.bar}><View style={[s.barFill, { width: `${percent(state.progress)}%` }]} /></View>
                <Text style={s.hint}>{progressText(state.progress)}</Text>
              </View>
              <Text style={[s.hint, s.center]}>{t('keepOpen')}</Text>
              <AnyvoButton label={t('cancel')} variant="secondary" onPress={() => abort.current?.abort()} />
            </>
          ) : null}

          {state.kind === 'done' ? (
            <>
              <View style={[s.card, s.doneCard]}>
                <Ionicons name="checkmark-circle" size={44} color={C.trackPrimary} accessible={false} />
                <Text style={s.cardTitle} accessibilityRole="header">{t('doneTitle')}</Text>
                <Text style={s.fileName}>{state.summary.rootName}.zip</Text>
                <Text style={s.hint}>{t('doneSummary', { size: formatSize(state.summary.bytes), files: state.summary.files })}</Text>
                {state.summary.missingFiles ? <Text style={s.warn}>{t('doneMissing', { n: state.summary.missingFiles })}</Text> : null}
                {state.summary.failedTables.length ? <Text style={s.warn}>{t('doneFailed')}</Text> : null}
                {state.summary.truncated ? <Text style={s.warn}>{t('doneTruncated')}</Text> : null}
                <AnyvoButton style={s.full} label={SHARE_KIND === 'share' ? t('share') : t('downloadAgain')} icon={SHARE_KIND === 'share' ? 'share-outline' : 'download-outline'}
                  onPress={() => { void share(state.uri); }} />
                <Text style={s.hint}>{t('openReadme')}</Text>
              </View>
              <View style={s.card}>
                <Text style={s.cardTitle}>{t('goodToKnowTitle')}</Text>
                <Text style={s.hint}>{SHARE_KIND === 'share' ? t('goodToKnow') : t('goodToKnowWeb')}</Text>
              </View>
            </>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.trackBg }, flex: { flex: 1 },
  content: { padding: 16, gap: 12, paddingBottom: 48, width: '100%', maxWidth: 640, alignSelf: 'center' },
  card: { borderRadius: 18, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard, padding: 14, gap: 6 },
  cardTitle: { color: C.trackText, fontSize: 16, fontWeight: '700' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 28 },
  itemText: { color: C.trackText, fontSize: 15, flex: 1 },
  hint: { color: 'rgba(255,255,255,0.7)', fontSize: 14, lineHeight: 21 },
  notice: { color: C.trackText, fontSize: 15, lineHeight: 22, backgroundColor: 'rgba(255,181,71,0.14)', borderRadius: 14, padding: 12 },
  warn: { color: '#FFD27A', fontSize: 14, lineHeight: 21, textAlign: 'center' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  center: { textAlign: 'center' },
  big: { color: C.trackText, fontSize: 28, fontWeight: '900' },
  bar: { height: 10, borderRadius: 5, backgroundColor: C.trackBorder, overflow: 'hidden', marginVertical: 6 },
  barFill: { height: '100%', backgroundColor: C.trackPrimary },
  doneCard: { alignItems: 'center', gap: 8, paddingVertical: 20 },
  fileName: { color: C.trackText, fontSize: 16, fontWeight: '800', textAlign: 'center' },
  full: { alignSelf: 'stretch', marginTop: 6 },
});
