import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { useDogTrackColor } from '@/features/tracking/hooks/useDogTrackColor';
import { useDogTrackSettings } from '@/features/tracking/hooks/useDogTrackSettings';
import { dogTrackSettingsSummary } from '@/features/tracking/dogTrackSettings/summary';
import { useDogActiveFaehrte } from '@/features/tracking/hooks/useActiveFaehrte';
import { TrackColorPicker } from '@/components/dogs/TrackColorPicker';
import { trackOverlayColorNameKey, type TrackOverlayColorValue } from '@/features/tracking/utils/trackOverlayColors';
import { updateDog } from '@/services/dogs';
import { getDogRecoveryTracks, type DogRecoveryTrack } from '@/features/tracking/services/dogTrackRecoveryService';
import { getTrackSessionById } from '@/features/tracking/services/trackService';
import { hasFinalSearchRun } from '@/features/tracking/store/trackRecovery';
import { TrackResumeCta } from './TrackResumeCta';
import { ActiveFaehrteCard } from './ActiveFaehrteCard';
import { reopenTarget } from '@/features/tracking/store/activeFaehrtenModel';

/** Always reachable in this dog's profile; reads local history even after a deliberate cancel removed the registry entry. */
export function DogTrackingPanel({ userId, dogId, dogName, lastTrackId }: { userId: string; dogId: string; dogName: string; lastTrackId?: string | null }) {
  const { t, locale } = useT();
  const router = useRouter();
  const active = useDogActiveFaehrte(dogId);
  const { dog, color, colorKey, storedKey, loading: colorLoading, refresh } = useDogTrackColor(dogId);
  const { settings: trackSettings, reload: reloadTrackSettings } = useDogTrackSettings(dogId);
  useFocusEffect(useCallback(() => { void reloadTrackSettings(); }, [reloadTrackSettings]));
  const [colorOpen, setColorOpen] = useState(false);
  const [showTracks, setShowTracks] = useState(false);
  // Abgebrochene Fährten sind standardmässig eingeklappt (Nutzerwunsch 2026-12-03: weniger Platz).
  const [showCancelled, setShowCancelled] = useState(false);
  const [savingColor, setSavingColor] = useState(false);
  const savingRef = useRef(false);
  const colorScope = useRef(`${userId}:${dogId}`);
  // eslint-disable-next-line react-hooks/refs -- Bewusst im Render: asynchrone Farb-Speicherung prüft den aktuellen Hund (vorbestehend seit 1221904b).
  colorScope.current = `${userId}:${dogId}`;
  const colorAlive = useRef(true);
  useEffect(() => { colorAlive.current = true; return () => { colorAlive.current = false; }; }, []);
  const [tracks, setTracks] = useState<DogRecoveryTrack[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [remoteResult, setRemoteResult] = useState<{ id: string; scope: string; final: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const generation = useRef(0);
  const scope = `${userId}:${dogId}:${revision}`;
  const [loadedScope, setLoadedScope] = useState('');
  const remoteFinal = remoteResult?.id === selected && remoteResult?.scope === scope ? remoteResult.final : null;
  const supported = !!dog && Object.prototype.hasOwnProperty.call(dog, 'track_overlay_color_key');
  useFocusEffect(useCallback(() => {
    let alive = true;
    setLoading(true); setFailed(false); setTracks([]); setSelected(null); setRemoteResult(null);
    if (!userId) { setLoading(false); return; }
    getDogRecoveryTracks(userId, dogId).then(rows => {
      if (!alive) return;
      // Vorausgewählt wird nur eine offene, nicht abgebrochene Fährte; Abgebrochene erst beim Aufklappen.
      setTracks(rows); setSelected(rows.find(r => !r.cancelled)?.id ?? null); setLoadedScope(scope);
    }).catch(() => { if (alive) setFailed(true); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [userId, dogId, scope]));
  useFocusEffect(useCallback(() => {
    const token = ++generation.current;
    setRemoteResult(null);
    if (!selected || loadedScope !== scope) return;
    getTrackSessionById(selected).then(({ data }) => {
      if (token !== generation.current) return;
      const own = data?.id === selected && data?.dog_id === dogId && data?.owner_id === userId;
      setRemoteResult({ id: selected, scope, final: own ? hasFinalSearchRun(data) : false });
    }).catch(() => { if (token === generation.current) setRemoteResult({ id: selected, scope, final: false }); });
    return () => { generation.current++; };
  }, [selected, loadedScope, scope, dogId, userId]));
  const saveColor = async (next: TrackOverlayColorValue | null) => {
    if (!supported || dog?.id !== dogId || dog.owner_id !== userId || savingRef.current) return false;
    const startedScope = colorScope.current;
    savingRef.current = true; setSavingColor(true);
    try {
      const result = await updateDog(dogId, { track_overlay_color_key: next });
      if (!colorAlive.current || startedScope !== colorScope.current) return false;
      if (result.error) throw result.error;
      await refresh();
      return true;
    } catch { if (colorAlive.current && startedScope === colorScope.current) Alert.alert(t('dog.trackColor.title'), t('dog.saveErrorPlain')); return false; }
    finally { savingRef.current = false; if (colorAlive.current) setSavingColor(false); }
  };
  const dateLabel = (date: string | null) => {
    const stamp = Date.parse(date ?? '');
    return Number.isFinite(stamp) ? new Date(stamp).toLocaleDateString(locale === 'gsw' ? 'de-CH' : locale, { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';
  };
  const savedTracks = tracks.filter(track => !track.cancelled);
  const cancelledTracks = tracks.filter(track => track.cancelled);
  const toggleCancelled = () => {
    const next = !showCancelled;
    setShowCancelled(next);
    // Beim Aufklappen ohne Auswahl die neueste noch nicht abgeschlossene abgebrochene Fährte zeigen.
    if (next && !selected) setSelected(cancelledTracks.find(track => !track.closed)?.id ?? null);
  };
  const selectedCta = selected && (remoteFinal == null ? <ActivityIndicator color={color} /> : remoteFinal ? <Text style={s.hint}>{t('track.profile.finished')}</Text> : <TrackResumeCta key={`${scope}:${selected}:${revision}`} sessionId={selected} dogId={dogId} userId={userId} hasRemoteSearchRun={remoteFinal} showUnavailable onClosed={() => setRevision(v => v + 1)} />);
  const detailsLink = selected && <TouchableOpacity style={s.link} onPress={() => router.push(`/track/${selected}` as never)} accessibilityRole="button"><Text style={s.linkText}>{t('track.profile.details')}</Text><Ionicons name="chevron-forward" size={16} color={C.trackPrimary} /></TouchableOpacity>;
  return <View style={s.panel} testID="dog-tracking-panel">
    <View style={s.header}><Ionicons name="footsteps-outline" size={21} color={color} /><Text style={s.title}>{t('track.profile.title')}</Text></View>
    <TouchableOpacity testID="dog-track-color-toggle" style={s.colorRow} onPress={() => setColorOpen(v => !v)} accessibilityRole="button" accessibilityState={{ expanded: colorOpen }}>
      <View style={[s.stripe, { backgroundColor: color }]} />
      <Text style={s.text}>{t('dog.trackColor.title')}{colorKey ? ` · ${t(trackOverlayColorNameKey(colorKey))}` : ''}</Text>
      <Ionicons name={colorOpen ? 'chevron-up' : 'chevron-down'} size={18} color={C.trackTextMut} />
    </TouchableOpacity>
    {colorOpen && <View style={{ gap: 10, paddingBottom: 12 }}>
      {colorLoading ? <ActivityIndicator color={color} /> : <>
        {!supported && <Text style={s.hint}>{t('dog.trackColor.unavailable')}</Text>}
        <TrackColorPicker key={`${userId}:${dogId}`} dogId={dogId} value={storedKey} onChange={saveColor} disabled={!supported || savingColor} />
        {savingColor && <ActivityIndicator color={color} />}
      </>}
    </View>}
    <TouchableOpacity testID="dog-track-settings-link" style={s.settingsRow} accessibilityRole="button"
      onPress={() => router.push({ pathname: '/dog-track-settings/[id]', params: { id: dogId, name: dogName } } as never)}>
      <View style={{ flex: 1 }}>
        <Text style={s.settingsTitle}>{t('track.settings.title')}</Text>
        <Text style={s.hint} numberOfLines={2}>{dogTrackSettingsSummary(trackSettings, t)}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={C.trackPrimary} />
    </TouchableOpacity>
    {active ? <ActiveFaehrteCard entry={active} dogName={dogName} onOpen={() => router.push(reopenTarget(active) as never)} /> : <>
      {loading ? <ActivityIndicator color={color} /> : failed ? <TouchableOpacity onPress={() => setRevision(v => v + 1)} accessibilityRole="button" style={s.link}><Text style={s.hint}>{t('track.profile.retry')}</Text></TouchableOpacity> : null}
      {loadedScope === scope && savedTracks.length > 0 && <>
        <Text style={s.hint}>{t('track.profile.saved')}</Text>
        {savedTracks.length > 1 && <TouchableOpacity testID="dog-recovery-choose" style={s.link} onPress={() => setShowTracks(v => !v)} accessibilityRole="button" accessibilityState={{ expanded: showTracks }}><Text style={s.linkText}>{t('track.profile.choose')} ({savedTracks.length})</Text><Ionicons name={showTracks ? 'chevron-up' : 'chevron-down'} size={16} color={C.trackPrimary} /></TouchableOpacity>}
        {(showTracks ? savedTracks : savedTracks.filter(track => track.id === selected)).map(track => <TouchableOpacity testID={`dog-recovery-track-${track.id}`} key={track.id} onPress={() => { setSelected(track.id); setShowTracks(false); }} accessibilityRole="radio" accessibilityState={{ selected: selected === track.id }} style={[s.savedRow, selected === track.id && s.selected]}>
          <Text style={s.text}>{dateLabel(track.date)} · {t('track.profile.open')}</Text>
          {selected === track.id && <Ionicons name="checkmark" size={18} color={color} />}
        </TouchableOpacity>)}
        {selected && savedTracks.some(track => track.id === selected) && <>{selectedCta}{detailsLink}</>}
      </>}
      {!loading && loadedScope === scope && savedTracks.length === 0 && <Text style={s.hint}>{t('track.profile.noOpen')}</Text>}
      {loadedScope === scope && cancelledTracks.length > 0 && <>
        <TouchableOpacity testID="dog-cancelled-toggle" style={s.link} onPress={toggleCancelled} accessibilityRole="button" accessibilityState={{ expanded: showCancelled }}>
          <Text style={s.linkText}>{t('track.profile.cancelledToggle')} ({cancelledTracks.length})</Text>
          <Ionicons name={showCancelled ? 'chevron-up' : 'chevron-down'} size={16} color={C.trackPrimary} />
        </TouchableOpacity>
        {showCancelled && cancelledTracks.map(track => track.closed
          // Abgebrochen und abgeschlossen: nur noch ein Eintrag «Datum · Abgebrochen», der zur Fährte führt.
          ? <TouchableOpacity testID={`dog-closed-track-${track.id}`} key={track.id} onPress={() => router.push(`/track/${track.id}` as never)} accessibilityRole="button" style={s.savedRow}>
            <Text style={s.text}>{dateLabel(track.date)} · {t('track.profile.cancelled')}</Text>
            <Ionicons name="chevron-forward" size={16} color={C.trackPrimary} />
          </TouchableOpacity>
          : <View key={track.id} style={{ gap: 10 }}>
            <TouchableOpacity testID={`dog-recovery-track-${track.id}`} onPress={() => setSelected(track.id)} accessibilityRole="radio" accessibilityState={{ selected: selected === track.id }} style={[s.savedRow, selected === track.id && s.selected]}>
              <Text style={s.text}>{dateLabel(track.date)} · {t('track.profile.cancelled')}</Text>
              {selected === track.id && <Ionicons name="checkmark" size={18} color={color} />}
            </TouchableOpacity>
            {selected === track.id && <>{selectedCta}{detailsLink}</>}
          </View>)}
      </>}
    </>}
    {lastTrackId && <TouchableOpacity style={s.link} onPress={() => router.push(`/track/${lastTrackId}` as never)} accessibilityRole="button"><Text style={s.linkText}>{t('track.preview.open')}</Text><Ionicons name="chevron-forward" size={16} color={C.trackPrimary} /></TouchableOpacity>}
  </View>;
}
const s = StyleSheet.create({
  panel: { borderWidth: 1, borderColor: C.trackBorder, borderRadius: 20, backgroundColor: C.trackCard, padding: 16, marginBottom: 14, gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 }, title: { color: C.trackText, fontSize: 17, fontWeight: '800' },
  colorRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 }, stripe: { width: 5, height: 28, borderRadius: 3, borderWidth: 0.5, borderColor: '#888888' },
  text: { flex: 1, color: C.trackText, fontSize: 13 }, hint: { color: C.trackTextSec, fontSize: 12, lineHeight: 18 },
  savedRow: { flexDirection: 'row', alignItems: 'center', padding: 12, minHeight: 48, gap: 8, borderRadius: 12, borderWidth: 1, borderColor: C.trackBorder },
  settingsRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: C.trackBorder },
  settingsTitle: { color: C.trackText, fontSize: 14, fontWeight: '700' },
  selected: { borderColor: C.trackPrimary }, link: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }, linkText: { color: C.trackPrimary, fontSize: 13, fontWeight: '700', flexShrink: 1 },
});
