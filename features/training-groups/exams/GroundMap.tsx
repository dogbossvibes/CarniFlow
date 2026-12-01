import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import type MapView from 'react-native-maps';
import { MAPS_AVAILABLE, RNMaps } from '@/components/tracking/TrackMap';
import { C } from '@/constants/colors';
import type { GeoPoint, GroundField } from '@/features/tracking-exchange/groups/groundService';
import { useExamGroundT } from './groundI18n';

const FIELD_COLORS = ['#00FFCC', '#FFB800', '#7AA2FF', '#FF7AC8', '#9BE15D', '#FF8A5B'];
export const fieldColor = (i: number) => FIELD_COLORS[i % FIELD_COLORS.length];
const ll = (p: GeoPoint) => ({ latitude: p.lat, longitude: p.lng });

/** Karte des Fährtengeländes. Mit onAdd/onMove lässt sich die Fläche zeichnen (nur Leitung). */
export function GroundMap({ outline, fields, selected, onAdd, onMove, onSelect }: {
  outline: GeoPoint[]; fields: GroundField[]; selected?: string | null;
  onAdd?: (p: GeoPoint) => void; onMove?: (index: number, p: GeoPoint) => void; onSelect?: (fieldId: string) => void;
}) {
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
  if (!MAPS_AVAILABLE || !RNMaps) return <Text style={s.text}>{t('noMaps')}</Text>;
  const Map = RNMaps.default, { Marker, Polygon, Polyline } = RNMaps;
  return (
    <View style={s.wrap}>
      <Map ref={map} style={s.map} mapType="hybrid" showsScale={false} showsUserLocation showsMyLocationButton={false} onMapReady={() => setReady(true)}
        initialRegion={{ latitude: initial?.lat ?? 47.3769, longitude: initial?.lng ?? 8.5417, latitudeDelta: 0.005, longitudeDelta: 0.005 }}
        onPress={e => { if (onAdd && e.nativeEvent.action !== 'marker-press') onAdd({ lat: e.nativeEvent.coordinate.latitude, lng: e.nativeEvent.coordinate.longitude }); }}>
        {outline.length >= 3 ? <Polygon coordinates={outline.map(ll)} strokeColor="#FFFFFF" strokeWidth={2} fillColor="rgba(255,255,255,0.08)" /> : null}
        {outline.length === 2 ? <Polyline coordinates={outline.map(ll)} strokeColor="#FFFFFF" strokeWidth={2} lineDashPattern={[6, 4]} /> : null}
        {fields.map((f, i) => (
          <Polygon key={f.fieldId} coordinates={f.polygon.map(ll)} strokeColor={fieldColor(i)} strokeWidth={f.fieldId === selected ? 4 : 2}
            fillColor={f.fieldId === selected ? 'rgba(0,255,204,0.25)' : 'rgba(0,0,0,0.15)'} tappable={!!onSelect} onPress={() => onSelect?.(f.fieldId)} />
        ))}
        {fields.map((f, i) => f.start ? <Marker key={`s-${f.fieldId}`} coordinate={ll(f.start)} pinColor={fieldColor(i)} title={t('field', { label: f.label })} /> : null)}
        {onMove ? outline.map((p, i) => (
          <Marker key={`o-${i}`} coordinate={ll(p)} draggable pinColor="#FFFFFF"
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
