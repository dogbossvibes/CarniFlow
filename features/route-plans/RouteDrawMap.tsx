import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { MAPS_AVAILABLE, RNMaps } from '@/components/tracking/TrackMap';
import { C } from '@/constants/colors';
import { MapPlaceSearch } from '@/features/address-search/MapPlaceSearch';
import { useAddressSearchT } from '@/features/address-search/i18n';
import type { Place } from '@/features/web/geocode';
import { expandedPath, kmMarks, type LatLng, type RouteEditAction, type RouteShape } from './model';
import type { RoutePlansT } from './i18n';

// Karte zum Zeichnen einer Strecke. Gleiche Karte wie im Live-Bild (Apple/Google, nur
// angezeigt, nichts vorgeladen oder gespeichert), gleiche Bedienung wie der Fährtenplaner:
// tippen = Punkt setzen, Punkt halten und ziehen = verschieben, Punkt antippen = auswählen.

const FALLBACK = { latitude: 47.3769, longitude: 8.5417 };
const LINE = '#00FFCC';

export function RouteDrawMap({ points, shape, selected, dispatch, t, bottomInset, topInset }: {
  points: readonly LatLng[];
  shape: RouteShape;
  selected: number | null;
  dispatch: (a: RouteEditAction) => void;
  t: RoutePlansT;
  topInset: number;
  bottomInset: number;
}) {
  const map = useRef<any>(null);
  const alive = useRef(true);
  const [issue, setIssue] = useState(false);
  const [start] = useState(() => points[0] ?? FALLBACK);
  // Gesuchter Ort: nur als Nadel zur Orientierung, nicht Teil der Strecke, wird nicht gespeichert.
  const [found, setFound] = useState<Place | null>(null);
  const ts = useAddressSearchT();
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const path = useMemo(() => expandedPath(points, shape), [points, shape]);
  // Beschriftung nur auf dem Hinweg (bei Hin & zurück liegen die Marken sonst doppelt).
  const marks = useMemo(() => kmMarks(shape === 'outBack' ? [...points] : path), [points, path, shape]);
  const closing = shape === 'loop' && points.length >= 2 ? [points[points.length - 1], points[0]] : null;

  const fit = () => {
    if (points.length >= 2) map.current?.fitToCoordinates(points, { edgePadding: { top: topInset + 40, bottom: bottomInset + 40, left: 50, right: 50 }, animated: true });
  };
  const locate = async () => {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!alive.current) return;
      if (perm.status !== 'granted') { setIssue(true); return; }
      setIssue(false);
      const fix = (await Location.getLastKnownPositionAsync()) ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
      if (alive.current && fix) map.current?.animateToRegion({ latitude: fix.coords.latitude, longitude: fix.coords.longitude, latitudeDelta: 0.012, longitudeDelta: 0.012 }, 350);
    } catch { if (alive.current) setIssue(true); }
  };
  const goTo = (pl: Place) => {
    setFound(pl);
    const d = pl.kind === 'address' ? 0.006 : 0.03;
    map.current?.animateToRegion({ latitude: pl.lat, longitude: pl.lng, latitudeDelta: d, longitudeDelta: d }, 450);
  };
  // Neue Strecke: einmal zum eigenen Standort; gespeicherte Strecke: ganz zeigen.
  const firstFit = useRef(false);
  const onReady = () => {
    if (firstFit.current) return;
    firstFit.current = true;
    if (points.length >= 2) fit(); else if (!points.length) void locate();
  };

  if (!MAPS_AVAILABLE || !RNMaps) {
    return (
      <View style={[StyleSheet.absoluteFill, s.fallback]}>
        <Ionicons name="map-outline" size={30} color="#7d8a87" />
        <Text style={s.fallbackText}>{t('mapUnavailable')}</Text>
      </View>
    );
  }
  const MapView = RNMaps.default, { Marker, Polyline } = RNMaps;
  return (
    <View style={StyleSheet.absoluteFill}>
      <MapView
        ref={map}
        testID="route-draw-map"
        provider={RNMaps.PROVIDER_DEFAULT}
        style={StyleSheet.absoluteFill}
        mapType="hybrid"
        showsUserLocation
        showsMyLocationButton={false}
        showsCompass={false}
        showsScale={false}
        pitchEnabled={false}
        mapPadding={{ top: topInset, right: 0, bottom: bottomInset, left: 0 }}
        onMapReady={onReady}
        initialRegion={{ latitude: start.latitude, longitude: start.longitude, latitudeDelta: 0.012, longitudeDelta: 0.012 }}
        onPress={(e: any) => { if (e?.nativeEvent?.action !== 'marker-press' && e?.nativeEvent?.coordinate) dispatch({ type: 'add', point: e.nativeEvent.coordinate }); }}
      >
        {points.length > 1 && <Polyline coordinates={[...points]} strokeColor="rgba(0,20,16,0.55)" strokeWidth={9} lineCap="round" lineJoin="round" zIndex={1} />}
        {points.length > 1 && <Polyline coordinates={[...points]} strokeColor={LINE} strokeWidth={5} lineCap="round" lineJoin="round" zIndex={2} />}
        {closing && <Polyline coordinates={closing} strokeColor="rgba(0,255,204,0.6)" strokeWidth={4} lineDashPattern={[8, 8]} zIndex={2} />}
        {marks.map(m => (
          <Marker key={`km${m.km}`} coordinate={m.at} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false} tappable={false}>
            <View style={s.km}><Text style={s.kmText}>{`${m.km} km`}</Text></View>
          </Marker>
        ))}
        {found && (
          <Marker key={`found-${found.id}`} coordinate={{ latitude: found.lat, longitude: found.lng }} pinColor={LINE}
            title={found.label} description={found.detail ?? undefined} tappable={false}
            accessibilityLabel={`${ts('pin')}: ${found.label}`} testID="route-found-pin" />
        )}
        {points.map((p, i) => {
          const first = i === 0, sel = i === selected, last = i === points.length - 1;
          return (
            <Marker key={`p${i}-${points.length}`} coordinate={p} draggable anchor={{ x: 0.5, y: 0.5 }}
              accessibilityLabel={first ? t('startA11y') : t('pointA11y', { n: i + 1 })}
              onPress={(e: any) => { e?.stopPropagation?.(); dispatch({ type: 'select', index: sel ? null : i }); }}
              onDragEnd={(e: any) => dispatch({ type: 'move', index: i, point: e.nativeEvent.coordinate })}>
              <View style={[s.dot, first && s.startDot, (sel || (last && !first && selected === null)) && s.activeDot]}>
                {first ? <Text style={s.startText}>S</Text> : null}
              </View>
            </Marker>
          );
        })}
      </MapView>
      <MapPlaceSearch style={[s.search, { top: topInset + 8 }]} onPick={goTo} onClear={() => setFound(null)} testID="route-place-search" />
      <View style={[s.controls, { top: topInset + 8 }]} pointerEvents="box-none">
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('location')} onPress={() => { void locate(); }} style={s.mapBtn}>
          <Ionicons name="locate" size={19} color={C.accent} />
        </TouchableOpacity>
        {points.length >= 2 && (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('fit')} onPress={fit} style={s.mapBtn}>
            <Ionicons name="scan-outline" size={19} color="#fff" />
          </TouchableOpacity>
        )}
      </View>
      {issue && <View style={[s.issue, { top: topInset + 64 }]} pointerEvents="none"><Text style={s.issueText}>{t('permission')}</Text></View>}
    </View>
  );
}

const s = StyleSheet.create({
  fallback: { alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#0b1214' },
  fallbackText: { color: '#9fb3ad', fontSize: 13 },
  controls: { position: 'absolute', right: 12, gap: 8 },
  search: { position: 'absolute', left: 12, right: 64, zIndex: 5 },
  mapBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(12,16,17,0.82)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  dot: { width: 18, height: 18, borderRadius: 9, backgroundColor: '#fff', borderWidth: 3, borderColor: '#003b30' },
  activeDot: { width: 24, height: 24, borderRadius: 12, backgroundColor: LINE, borderColor: '#fff' },
  startDot: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#2ecc71', borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  startText: { color: '#00231b', fontSize: 12, fontWeight: '900' },
  km: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.65)' },
  kmText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  issue: { position: 'absolute', left: 12, right: 68, padding: 10, borderRadius: 12, backgroundColor: 'rgba(12,16,17,0.86)' },
  issueText: { color: '#fff', fontSize: 12.5 },
});
