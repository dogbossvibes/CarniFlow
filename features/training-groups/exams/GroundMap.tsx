import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import type MapView from 'react-native-maps';
import { MAPS_AVAILABLE, RNMaps } from '@/components/tracking/TrackMap';
import { C } from '@/constants/colors';
import type { GeoPoint, GroundBarrier, GroundField } from '@/features/tracking-exchange/groups/groundService';
import { useExamGroundT } from './groundI18n';

const FIELD_COLORS = ['#00FFCC', '#FFB800', '#7AA2FF', '#FF7AC8', '#9BE15D', '#FF8A5B'];
/** Browser (GroundMap.web.tsx). Die App nutzt davon activePoint, onPointSelect und onReady (flyTo). */
export type GroundMapApi = { zoomIn: () => void; zoomOut: () => void; fit: () => void; locate: () => Promise<boolean>; flyTo: (p: GeoPoint, zoom?: number) => void };
export type GroundMapWebOnly = {
  fill?: boolean; overlay?: ReactNode; drawCursor?: boolean; baseLayer?: 'chImage' | 'chMap' | 'deMap';
  activePoint?: number | null; onPointSelect?: (index: number | null) => void;
  onRemove?: (index: number) => void; onInsert?: (after: number, p: GeoPoint) => void; onReady?: (api: GroundMapApi) => void;
};
export const fieldColor = (i: number) => FIELD_COLORS[i % FIELD_COLORS.length];
const ll = (p: GeoPoint) => ({ latitude: p.lat, longitude: p.lng });

const BARRIER_COLOR = '#FF5A5A';

/**
 * Karte des Fährtengeländes. onAdd = Tipp auf die Karte (Fläche, Sperrlinie oder Zufahrt, je nach Modus
 * der Leitung), onMove = Eckpunkt der Fläche verschoben. Skizzen sehen nur Leitung und Leger:in.
 */
export function GroundMap({ outline, fields, selected, onAdd, onMove, onSelect, barriers = [], pending = [], access = null, height, activePoint = null, onPointSelect, onReady }: {
  outline: GeoPoint[]; fields: GroundField[]; selected?: string | null;
  onAdd?: (p: GeoPoint) => void; onMove?: (index: number, p: GeoPoint) => void; onSelect?: (fieldId: string) => void;
  barriers?: GroundBarrier[]; pending?: GeoPoint[]; access?: GeoPoint | null;
  /** Kartenhöhe; ohne Angabe 340. */ height?: number;
} & GroundMapWebOnly) {
  const t = useExamGroundT();
  const map = useRef<MapView>(null), alive = useRef(true), busy = useRef(false);
  const [ready, setReady] = useState(false), [issue, setIssue] = useState(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const all = outline.length ? outline : fields.flatMap(f => f.polygon);
  const [initial] = useState(() => all[0]);
  const fit = () => { if (all.length) map.current?.fitToCoordinates(all.map(ll), { edgePadding: { top: 40, bottom: 40, left: 40, right: 40 }, animated: true }); };
  const fitted = useRef(false);
  useEffect(() => {
    if (ready && !fitted.current && all.length) { fitted.current = true; fit(); }
    // Nur beim ersten Anzeigen einpassen; Zeichnen soll die Kamera nicht verschieben.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, all.length > 0]);
  const locate = async () => {
    if (busy.current) return; busy.current = true; setIssue(false);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!alive.current) return;
      if (permission.status !== 'granted') { setIssue(true); return; }
      const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      if (alive.current) map.current?.animateToRegion({ ...fix.coords, latitudeDelta: 0.004, longitudeDelta: 0.004 }, 350);
    } catch { if (alive.current) setIssue(true); }
    finally { busy.current = false; }
  };
  // Ortssuche: Karte auf den gewählten Ort setzen.
  useEffect(() => {
    onReady?.({
      zoomIn: () => {}, zoomOut: () => {}, fit, locate: async () => { await locate(); return true; },
      flyTo: (p: GeoPoint) => map.current?.animateToRegion({ latitude: p.lat, longitude: p.lng, latitudeDelta: 0.004, longitudeDelta: 0.004 }, 350),
    });
    // Einmal beim Anzeigen; die Funktionen lesen die Karte über die Ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!MAPS_AVAILABLE || !RNMaps) return <Text style={s.text}>{t('noMaps')}</Text>;
  const Map = RNMaps.default, { Marker, Polygon, Polyline } = RNMaps;
  return (
    <View style={s.wrap}>
      <Map ref={map} style={[s.map, height ? { height } : null]} mapType="hybrid" showsScale={false} showsUserLocation showsMyLocationButton={false} onMapReady={() => setReady(true)}
        initialRegion={{ latitude: initial?.lat ?? 47.3769, longitude: initial?.lng ?? 8.5417, latitudeDelta: 0.005, longitudeDelta: 0.005 }}
        onPress={e => { if (onAdd && e.nativeEvent.action !== 'marker-press') onAdd({ lat: e.nativeEvent.coordinate.latitude, lng: e.nativeEvent.coordinate.longitude }); }}>
        {outline.length >= 3 ? <Polygon coordinates={outline.map(ll)} strokeColor="#FFFFFF" strokeWidth={2} fillColor="rgba(255,255,255,0.08)" /> : null}
        {outline.length === 2 ? <Polyline coordinates={outline.map(ll)} strokeColor="#FFFFFF" strokeWidth={2} lineDashPattern={[6, 4]} /> : null}
        {fields.map((f, i) => (
          <Polygon key={f.fieldId} coordinates={f.polygon.map(ll)} strokeColor={fieldColor(i)} strokeWidth={f.fieldId === selected ? 4 : 2}
            fillColor={f.fieldId === selected ? 'rgba(0,255,204,0.25)' : 'rgba(0,0,0,0.15)'} tappable={!!onSelect} onPress={() => onSelect?.(f.fieldId)} />
        ))}
        {fields.map((f, i) => f.start ? <Marker key={`s-${f.fieldId}`} coordinate={ll(f.start)} pinColor={fieldColor(i)} title={t('field', { label: f.label })} /> : null)}
        {fields.map((f, i) => f.sketch ? <Polyline key={`k-${f.fieldId}`} coordinates={f.sketch.points.map(ll)} strokeColor={fieldColor(i)} strokeWidth={3} lineDashPattern={[8, 6]} /> : null)}
        {fields.flatMap((f, i) => (f.sketch?.articles ?? []).map((a, k) => (
          <Marker key={`a-${f.fieldId}-${k}`} coordinate={ll(a)} pinColor={C.warning} title={`${t('field', { label: f.label })} · ${k + 1}`} />
        )))}
        {barriers.map((b, i) => <Polyline key={`b-${i}`} coordinates={b.points.map(ll)} strokeColor={BARRIER_COLOR} strokeWidth={4} />)}
        {pending.length >= 2 ? <Polyline coordinates={pending.map(ll)} strokeColor={BARRIER_COLOR} strokeWidth={3} lineDashPattern={[4, 4]} /> : null}
        {pending.map((p, i) => <Marker key={`p-${i}`} coordinate={ll(p)} pinColor={BARRIER_COLOR} />)}
        {access ? <Marker coordinate={ll(access)} pinColor="#7AA2FF" title={t('modeAccess')} /> : null}
        {onMove ? outline.map((p, i) => (
          <Marker key={`o-${i}`} coordinate={ll(p)} draggable pinColor={activePoint === i ? C.trackPrimary : '#FFFFFF'}
            onPress={onPointSelect ? () => onPointSelect(activePoint === i ? null : i) : undefined}
            onDragEnd={e => onMove(i, { lat: e.nativeEvent.coordinate.latitude, lng: e.nativeEvent.coordinate.longitude })} />
        )) : null}
      </Map>
      <View style={s.controls}>
        <Pressable accessibilityRole="button" style={s.button} onPress={fit}><Text style={s.text}>{t('fit')}</Text></Pressable>
        <Pressable accessibilityRole="button" style={s.button} onPress={() => { void locate(); }}><Text style={s.text}>{t('myLocation')}</Text></Pressable>
      </View>
      {issue ? <Text accessibilityRole="alert" style={s.text}>{t('locationDenied')}</Text> : null}
    </View>
  );
}
const s = StyleSheet.create({
  wrap: { gap: 8 }, map: { height: 340, borderRadius: 18 }, controls: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { minHeight: 48, padding: 12, borderRadius: 12, backgroundColor: C.cardAlt, justifyContent: 'center' }, text: { color: C.white },
});
