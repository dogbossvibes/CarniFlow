import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, PixelRatio, Platform, ScrollView, Share, StyleSheet, Switch, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as ImagePicker from 'expo-image-picker';
import type Svg from 'react-native-svg';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { useSession } from '@/hooks/useSession';
import { useDogs } from '@/hooks/useDogs';
import { useHomeZones } from '@/features/home-zone/store';
import { listZughundRuns, loadZughundDetail, toLoadRuns, type ZughundDetail } from '@/features/zughund/history';
import { discLabelKey, displayElevationGain, dogLoad } from '@/features/zughund/model';
import { useZughundT, type ZughundKey } from '@/features/zughund/i18n';
import { formatClock, formatKm, formatOneDecimal, formatPace, ZUGHUND_ACCENT as ACCENT } from '@/features/zughund/ui';
import {
  exportPlan, fitBounds, homeZoneFog, joinNames, mapEdgePadding, mapFitCoords, mercatorProjector, outsideHomeZones, SHARE_TEMPLATES, shareRoute, shareSize, shareStats,
  type ShareFormat, type ShareTemplate,
} from '@/features/zughund/share/model';
import { MapSnapshot, type MapShot } from '@/features/zughund/share/MapSnapshot';
import { mapBoxFor, ShareCanvas, routeBoxFor, type ShareContent } from '@/features/zughund/share/ShareCanvas';
import { usePhotoData } from '@/features/zughund/share/usePhotoData';
import { PhotoCropOverlay } from '@/features/zughund/share/PhotoCropOverlay';
import { isCentered, PHOTO_CROP_CENTER, photoFrameFor, type PhotoCrop } from '@/features/zughund/share/photoCrop';

// Teilen eines Zughund-Laufs: vier Vorlagen (Foto, Route, Hund, Sticker) als Bild
// oder kurz als Text. Nur lesend; es wird nichts gespeichert oder hochgeladen.
// Das Bild zeigt nie Uhrzeit oder Wetter, die Heimzone fehlt immer. Die Vorlage
// «Route» zeigt auf Wunsch ein Luftbild (Schalter «Karte zeigen»), Heimzonen darauf
// sind zugedeckt; ohne Netz oder Karte bleibt der dunkle Grund wie bisher.
const STAT_LABEL: Record<string, ZughundKey> = {
  time: 'statTime', pace: 'statPace', speed: 'statSpeed', maxSpeed: 'statMaxSpeed', climb: 'statClimb',
};
const TPL_LABEL: Record<ShareTemplate, ZughundKey> = { photo: 'tplPhoto', route: 'tplRoute', dog: 'tplDog', sticker: 'tplSticker' };

export default function ZughundShareScreen() {
  const t = useZughundT();
  const { locale } = useT();
  const comma = locale !== 'en';
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const runId = typeof id === 'string' ? id : null;
  const { session } = useSession();
  const { dogs } = useDogs();
  const zones = useHomeZones();
  const uid = session?.user?.id ?? null;
  const { width: screenW } = useWindowDimensions();

  const [detail, setDetail] = useState<ZughundDetail | null | undefined>(undefined);
  const [weekKm, setWeekKm] = useState<number | null>(null);
  const [weekRatio, setWeekRatio] = useState(0);
  const [template, setTemplate] = useState<ShareTemplate>('route');
  const [format, setFormat] = useState<ShareFormat>('story');
  const [showRoute, setShowRoute] = useState(true);
  const [showMap, setShowMap] = useState(true);
  const [shotFor, setShotFor] = useState<{ key: string; shot: MapShot | null } | null>(null);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Ausschnitt des Fotos je Vorlage und Foto (nur fürs Teilen-Bild, wird nicht gespeichert).
  const [cropFor, setCropFor] = useState<Record<string, PhotoCrop>>({});
  const [editing, setEditing] = useState(false);
  const canvasRef = useRef<Svg>(null);
  // Unsichtbare zweite Leinwand in voller Bildgrösse nur für den Export (siehe exportPlan).
  const exportRef = useRef<Svg>(null);

  useEffect(() => {
    if (!uid || !runId) return;
    let alive = true;
    void loadZughundDetail(uid, runId).then(d => { if (alive) setDetail(d); });
    return () => { alive = false; };
  }, [uid, runId]);

  const d = detail?.data ?? null;
  const startedAt = detail?.startedAt ?? null;
  const firstDogId = d?.dogIds[0] ?? null;

  useEffect(() => {
    if (!uid || !detail || !firstDogId) return;
    let alive = true;
    void listZughundRuns(uid).then(list => {
      if (!alive) return;
      const ref = detail.startedAt ? Date.parse(detail.startedAt) + 60_000 : Date.now();
      const load = dogLoad(toLoadRuns(list), firstDogId, Number.isFinite(ref) ? ref : Date.now());
      setWeekKm(load.weekKm > 0 ? load.weekKm : null);
      // Ring: Wochenkilometer gegenüber dem Schnitt der Wochen davor (ohne Schnitt: voll).
      setWeekRatio(load.avgKm && load.avgKm > 0 ? Math.min(1, load.weekKm / load.avgKm) : load.weekKm > 0 ? 1 : 0);
    }).catch(() => {});
    return () => { alive = false; };
  }, [uid, detail, firstDogId]);

  const dogNames = useMemo(() => (d ? d.dogIds.map(x => dogs.find(g => g.id === x)?.name).filter((n): n is string => !!n) : []), [d, dogs]);
  const profilePhoto = useMemo(() => dogs.find(g => g.id === firstDogId)?.photo_url ?? null, [dogs, firstDogId]);
  const usesPhoto = template === 'photo' || template === 'dog';
  const photoSource = usesPhoto ? (photoUri ?? profilePhoto) : null;
  const photoData = usePhotoData(photoSource);
  const cropKey = `${template}|${photoSource ?? ''}`;
  const crop = cropFor[cropKey] ?? PHOTO_CROP_CENTER;
  const setCrop = (c: PhotoCrop) => setCropFor(m => ({ ...m, [cropKey]: c }));
  const photoSize = useMemo(() => (photoData && photoData.w > 0 ? { w: photoData.w, h: photoData.h } : null), [photoData]);
  const isEditing = editing && usesPhoto && !!photoData;
  const { width: W, height: H } = shareSize(template, format);
  const box = routeBoxFor(template, format, W, H);
  const previewW = Math.min(screenW - 48, H > W ? 300 : 340);
  const previewH = Math.round(previewW * (H / W));

  // Karte für «Route», «Hund» und «Sticker» (Kachel), nur mit sichtbarer Route und geladenen Heimzonen.
  const mapCoords = useMemo(() => (d && showRoute ? mapFitCoords(d.route, zones) : []), [d, zones, showRoute]);
  const mapTemplate = template === 'route' || template === 'dog' || template === 'sticker';
  const wantsMap = mapTemplate && showRoute && showMap && mapCoords.length >= 2;
  const mapKey = `${template}-${format}-${previewW}-${mapCoords.length}`;
  const mapBox = mapBoxFor(template, format, W, H);
  const mapFit = useMemo(() => (wantsMap ? fitBounds(mapCoords, mapBox, W, H) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mapBox hängt nur an Vorlage/Format/Grösse
    [wantsMap, mapCoords, template, format, W, H]);
  const shot = wantsMap && shotFor?.key === mapKey ? shotFor.shot : null;
  const mapState = !wantsMap ? 'idle' : shotFor?.key !== mapKey ? 'loading' : shot ? 'ready' : 'failed';
  const projector = useMemo(() => (wantsMap && shot ? mercatorProjector(shot.bounds, W, H) : undefined), [wantsMap, shot, W, H]);
  const mapLayer = useMemo(() => (projector && shot && zones ? {
    uri: shot.uri, fog: homeZoneFog(zones, projector, W, H), credit: t(Platform.OS === 'ios' ? 'mapCreditApple' : 'mapCreditGoogle'),
  } : null), [projector, shot, zones, W, H, t]);

  const route = useMemo(() => {
    if (!d || template === 'dog') return null;   // «Hund»: Karte ja, Route nein
    const sz = shareSize(template, format);
    return shareRoute(d.route, zones, routeBoxFor(template, format, sz.width, sz.height), showRoute, template === 'route' || template === 'sticker' ? projector : undefined);
  }, [d, zones, template, format, showRoute, projector]);
  const routeCut = useMemo(() => {
    if (!d || !zones || !showRoute || (template === 'dog' && !wantsMap) || d.route.length < 2) return false;
    return outsideHomeZones(d.route, zones).reduce((n, p) => n + p.length, 0) < d.route.length;
  }, [d, zones, showRoute, template, wantsMap]);

  const content: ShareContent | null = useMemo(() => {
    if (!d) return null;
    const discipline = t(discLabelKey(d.discipline, d.dogMode) as ZughundKey);
    const names = joinNames(dogNames, t('andWord'));
    const stats = shareStats({ ...d, elevationGainM: displayElevationGain(d) }, {
      clock: formatClock, pace: x => formatPace(x), oneDecimal: x => formatOneDecimal(x, comma),
    }).map(st => ({ label: t(STAT_LABEL[st.key]), value: st.value }));
    return {
      discipline,
      dogsLine: names ? t('withDogs', { names }) : '',
      dogName: dogNames[0] ?? discipline,
      date: startedAt ? new Date(startedAt).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' }) : '',
      km: formatKm(d.distanceM, comma),
      stats,
      weekLine: weekKm != null ? t('weekKmShare', { km: formatOneDecimal(weekKm, comma) }) : null,
      weekRatio,
      recordedWith: t('recordedWith'),
      photoUri: usesPhoto ? (photoData?.uri ?? null) : null,
      photoSize,
      photoCrop: crop,
    };
  }, [d, dogNames, t, comma, startedAt, locale, weekKm, weekRatio, usesPhoto, photoData, photoSize, crop]);

  const pickPhoto = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (perm.status !== 'granted') { Alert.alert(t('photoPermission')); return; }
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });
      if (!res.canceled && res.assets[0]) setPhotoUri(res.assets[0].uri);
    } catch { Alert.alert(t('shareFailed')); }
  };

  const shareImage = async () => {
    const svg = exportRef.current as unknown as { toDataURL?: (cb: (b64: string) => void, o?: { width: number; height: number }) => void } | null;
    if (!svg?.toDataURL || !FileSystem.cacheDirectory) { Alert.alert(t('shareUnavailable')); return; }
    setBusy(true);
    try {
      if (!(await Sharing.isAvailableAsync())) { Alert.alert(t('shareUnavailable')); return; }
      const b64 = await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), 15_000);
        svg.toDataURL!(data => { clearTimeout(timer); resolve(data); }, exportPlan(W, H, Platform.OS, PixelRatio.get()).dataUrlSize);
      });
      const dir = `${FileSystem.cacheDirectory}zughund-share/`;
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
      const uri = `${dir}anyvo-${template}-${Date.now()}.png`;
      await FileSystem.writeAsStringAsync(uri, b64.replace(/^data:image\/png;base64,/, ''), { encoding: FileSystem.EncodingType.Base64 });
      await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: t('shareTitle') });
    } catch {
      Alert.alert(t('shareFailed'));
    } finally {
      setBusy(false);
    }
  };

  const shareText = async () => {
    if (!d) return;
    try {
      await Share.share({ message: t('shareMessage', {
        disc: t(discLabelKey(d.discipline, d.dogMode) as ZughundKey), dogs: joinNames(dogNames, t('andWord')) || '—',
        km: formatKm(d.distanceM, comma), time: formatClock(d.durationS),
      }) });
    } catch { Alert.alert(t('shareFailed')); }
  };

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <View style={s.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/zughund' as never))} style={s.iconBtn}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <Text style={[s.title, { flex: 1, textAlign: 'center' }]}>{t('shareTitle')}</Text>
        <View style={s.iconBtn} />
      </View>
      {detail === undefined ? <ActivityIndicator style={{ marginTop: 60 }} color={ACCENT} /> : !d || !content ? (
        <Text style={[s.meta, { margin: 24 }]}>{t('notFound')}</Text>
      ) : (
        <ScrollView contentContainerStyle={s.content} scrollEnabled={!isEditing}>
          <View style={s.tabs} accessibilityRole="tablist">
            {SHARE_TEMPLATES.map(tp => (
              <TouchableOpacity key={tp} testID={`zughund-share-tpl-${tp}`} accessibilityRole="tab" accessibilityState={{ selected: template === tp }}
                onPress={() => { setTemplate(tp); setEditing(false); }} style={[s.tab, template === tp && s.tabOn]}>
                <Text style={[s.tabText, template === tp && s.tabTextOn]}>{t(TPL_LABEL[tp])}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={[s.preview, template === 'sticker' && s.previewSticker]}>
            <View style={{ width: previewW, height: previewH }}>
              {wantsMap && (
                <MapSnapshot key={mapKey} coords={mapCoords} width={previewW} height={previewH}
                  padding={mapEdgePadding(mapBox, W, H, previewW, previewH)} fit={mapFit}
                  onResult={r => setShotFor({ key: mapKey, shot: r })} />
              )}
              <ShareCanvas ref={canvasRef} template={template} width={W} height={H} previewWidth={previewW}
                content={content} route={route ?? { lines: [], start: null, end: null }} routeBox={box} map={wantsMap ? mapLayer : null} />
              {/* Export: gleiche Zeichnung, aber so gross, dass das PNG genau W × H Pixel hat. */}
              <View style={s.exportHost} pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                <ShareCanvas ref={exportRef} template={template} width={W} height={H} previewWidth={exportPlan(W, H, Platform.OS, PixelRatio.get()).viewWidth}
                  content={content} route={route ?? { lines: [], start: null, end: null }} routeBox={box} map={wantsMap ? mapLayer : null} />
              </View>
              {isEditing && (template === 'photo' || template === 'dog') && (
                <PhotoCropOverlay testID="zughund-share-crop-area" frame={photoFrameFor(template, W, H)} scale={previewW / W} img={photoSize}
                  crop={crop} onChange={setCrop} round={template === 'dog'} hint={t('sharePhotoAdjustHint')} />
              )}
            </View>
          </View>
          {isEditing && (
            <View style={s.editBar}>
              <TouchableOpacity testID="zughund-share-crop-reset" accessibilityRole="button" onPress={() => setCrop(PHOTO_CROP_CENTER)} style={[s.editBtn, s.editBtnGhost]}>
                <Text style={s.editBtnGhostText}>{t('sharePhotoAdjustReset')}</Text>
              </TouchableOpacity>
              <TouchableOpacity testID="zughund-share-crop-done" accessibilityRole="button" onPress={() => setEditing(false)} style={[s.editBtn, s.editBtnDone]}>
                <Text style={s.editBtnDoneText}>{t('sharePhotoAdjustDone')}</Text>
              </TouchableOpacity>
            </View>
          )}
          {wantsMap && mapState === 'loading' && <Text style={s.meta}>{t('shareMapLoading')}</Text>}
          {wantsMap && mapState === 'failed' && <Text style={s.meta}>{t('shareMapFailed')}</Text>}

          {template === 'sticker' ? <Text style={s.meta}>{t('shareStickerInfo')}</Text> : (
            <View style={s.tabs}>
              {(['story', 'post'] as const).map(f => (
                <TouchableOpacity key={f} testID={`zughund-share-format-${f}`} accessibilityRole="button" accessibilityState={{ selected: format === f }}
                  onPress={() => setFormat(f)} style={[s.tab, format === f && s.tabOn]}>
                  <Text style={[s.tabText, format === f && s.tabTextOn]}>{t(f === 'story' ? 'shareStory' : 'sharePost')}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {(
            <View style={s.row}>
              <View style={{ flex: 1 }}>
                <Text style={s.rowTitle}>{t('shareRoute')}</Text>
                <Text style={s.meta}>{t('shareRouteHint')}</Text>
              </View>
              <Switch testID="zughund-share-route" value={showRoute} onValueChange={setShowRoute} accessibilityLabel={t('shareRoute')}
                trackColor={{ true: ACCENT, false: C.border }} />
            </View>
          )}
          {mapTemplate && showRoute && (
            <View style={s.row}>
              <View style={{ flex: 1 }}>
                <Text style={s.rowTitle}>{t('shareMap')}</Text>
                <Text style={s.meta}>{t('shareMapHint')}</Text>
              </View>
              <Switch testID="zughund-share-map-toggle" value={showMap} onValueChange={setShowMap} accessibilityLabel={t('shareMap')}
                trackColor={{ true: ACCENT, false: C.border }} />
            </View>
          )}
          {routeCut && <Text style={s.meta}>{t('shareRouteCut')}</Text>}

          {usesPhoto && photoData && !isEditing && (
            <View style={s.row}>
              <View style={{ flex: 1 }}>
                <Text style={s.rowTitle}>{t('sharePhotoAdjust')}</Text>
                {!isCentered(crop) && <Text style={s.meta}>{t('sharePhotoAdjustCustom')}</Text>}
              </View>
              <TouchableOpacity testID="zughund-share-crop" accessibilityRole="button" onPress={() => setEditing(true)} style={s.smallBtn}>
                <Text style={s.link}>{t('sharePhotoAdjustOpen')}</Text>
              </TouchableOpacity>
            </View>
          )}
          {usesPhoto && (
            <View style={s.row}>
              <Text style={[s.rowTitle, { flex: 1 }]}>{t('sharePhoto')}</Text>
              {photoUri ? (
                <TouchableOpacity accessibilityRole="button" onPress={() => setPhotoUri(null)} style={s.smallBtn}>
                  <Text style={s.link}>{t('sharePhotoReset')}</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity testID="zughund-share-photo" accessibilityRole="button" onPress={pickPhoto} style={s.smallBtn}>
                <Text style={s.link}>{t('sharePhotoPick')}</Text>
              </TouchableOpacity>
            </View>
          )}

          <TouchableOpacity testID="zughund-share-image" accessibilityRole="button" disabled={busy} onPress={shareImage} style={[s.primary, busy && { opacity: 0.6 }]}>
            {busy ? <ActivityIndicator color="#04201a" /> : <Ionicons name="share-outline" size={20} color="#04201a" />}
            <Text style={s.primaryText}>{t('shareImage')}</Text>
          </TouchableOpacity>
          <TouchableOpacity testID="zughund-share-text" accessibilityRole="button" onPress={shareText} style={s.secondary}>
            <Text style={s.secondaryText}>{t('shareAsText')}</Text>
          </TouchableOpacity>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  // Hält die Export-Leinwand unsichtbar im Layout (gezeichnet wird sie trotzdem in voller Grösse).
  exportHost: { position: 'absolute', left: 0, top: 0, width: 1, height: 1, overflow: 'hidden', opacity: 0 },
  safe: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6 },
  title: { color: C.white, fontSize: 17, fontWeight: '800' },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 18, paddingBottom: 40, gap: 12 },
  tabs: { flexDirection: 'row', gap: 6, backgroundColor: C.card, borderRadius: 14, padding: 4, borderWidth: 1, borderColor: C.border },
  tab: { flex: 1, minHeight: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: ACCENT },
  tabText: { color: C.textMuted, fontSize: 13, fontWeight: '700' },
  tabTextOn: { color: '#04201a' },
  preview: { alignItems: 'center', borderRadius: 22, overflow: 'hidden', paddingVertical: 8 },
  previewSticker: { backgroundColor: '#2a3a36' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.border, paddingHorizontal: 14, minHeight: 56 },
  rowTitle: { color: C.white, fontSize: 15, fontWeight: '700' },
  meta: { color: C.textMuted, fontSize: 13, lineHeight: 18 },
  smallBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 6 },
  editBar: { flexDirection: 'row', gap: 10 },
  editBtn: { flex: 1, minHeight: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  editBtnGhost: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  editBtnGhostText: { color: C.white, fontSize: 15, fontWeight: '800' },
  editBtnDone: { backgroundColor: ACCENT },
  editBtnDoneText: { color: '#04201a', fontSize: 15, fontWeight: '800' },
  link: { color: C.accent, fontSize: 14, fontWeight: '700' },
  primary: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', minHeight: 54, borderRadius: 27, backgroundColor: ACCENT, marginTop: 4 },
  primaryText: { color: '#04201a', fontSize: 16, fontWeight: '800' },
  secondary: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: C.white, fontSize: 15, fontWeight: '700' },
});
