import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MAPS_AVAILABLE, RNMaps } from '@/components/tracking/TrackMap';
import { Glass } from '@/components/ui/Glass';
import { OfflineAttribution, OfflineTileLayers, useIsOnline, useOfflineLayerSources } from '@/features/offline-maps/OfflineTileLayer';
import { useSmartTrackCamera } from '@/features/tracking/hooks/useSmartTrackCamera';
import { hapticTap } from '@/features/tracking/utils/haptics';
import type { HomeZone } from '@/features/home-zone/zones';
import type { Fix, WalkMark } from './model';
import type { LatLng } from '@/features/route-plans/model';

// ──────────────────────────────────────────────────────────────────────────
// Karte des Spaziergangs: flach von oben, Norden oben (Gehtempo braucht kein 3D).
// Route türkis, Pipi/Kot als kleine Marken, Heimzonen grau. Nutzt den Kamera-
// Controller der Fährte nur lesend. Reine Darstellung: kein Einfluss auf Aufnahme
// oder Daten. Die Heimzone wird hier nur angezeigt; was gespeichert wird, regelt model.ts.
// ──────────────────────────────────────────────────────────────────────────

const ACCENT = '#00FFCC';
const OUTLINE = 'rgba(4,17,15,0.55)';
const FALLBACK = { lat: 47.3769, lng: 8.5417 };

export const GassiLiveMap = memo(function GassiLiveMap({ points, marks, zones, topInset, bottomInset, labels, extraControl, plannedPath }: {
  points: readonly Fix[];
  /** Freiwillig geplante Strecke: weisse gestrichelte Linie (nur Orientierung). */
  plannedPath?: readonly LatLng[] | null;
  marks: readonly WalkMark[];
  zones: readonly HomeZone[];
  topInset: number;
  bottomInset: number;
  labels: { unavailable: string; recenter: string };
  extraControl?: ReactNode;
}) {
  const mapRef = useRef<any>(null);
  const [ready, setReady] = useState(false);
  const offlineSources = useOfflineLayerSources();
  const isOnline = useIsOnline(offlineSources.length > 0);
  const last = points[points.length - 1] ?? null;
  const position = useMemo(() => (last ? { lat: last.lat, lng: last.lng } : null), [last]);
  const coords = useMemo(() => points.map(p => ({ latitude: p.lat, longitude: p.lng })), [points]);
  const placed = useMemo(() => marks.filter(m => m.lat != null && m.lng != null), [marks]);

  const camera = useSmartTrackCamera({ position, enabled: ready, initialPitched: false, initialMode: 'north' });
  const attach = camera.attachMap;
  useEffect(() => { attach(mapRef.current); }, [attach, ready]);

  if (!MAPS_AVAILABLE || !RNMaps) {
    return (
      <View style={[StyleSheet.absoluteFill, s.fallback]}>
        <Ionicons name="map-outline" size={30} color="#7d8a87" />
        <Text style={s.fallbackText}>{labels.unavailable}</Text>
      </View>
    );
  }
  const MapView = RNMaps.default, Polyline = RNMaps.Polyline, Circle = RNMaps.Circle;
  const initial = position ?? FALLBACK;
  return (
    <View style={StyleSheet.absoluteFill}>
      <MapView
        ref={mapRef}
        testID="gassi-live-map"
        provider={RNMaps.PROVIDER_DEFAULT}
        style={StyleSheet.absoluteFill}
        mapType="hybrid"
        showsUserLocation={!position}
        showsCompass={false}
        showsMyLocationButton={false}
        showsScale={false}
        pitchEnabled={false}
        rotateEnabled={false}
        mapPadding={{ top: topInset, right: 0, bottom: bottomInset, left: 0 }}
        onMapReady={() => setReady(true)}
        onPanDrag={() => camera.onUserGesture()}
        initialRegion={{ latitude: initial.lat, longitude: initial.lng, latitudeDelta: 0.006, longitudeDelta: 0.006 }}
      >
        <OfflineTileLayers UrlTile={RNMaps.UrlTile} sources={offlineSources} online={isOnline} />
        {zones.map(z => (
          <Circle key={z.id} center={{ latitude: z.lat, longitude: z.lng }} radius={z.radiusM}
            fillColor="rgba(29,38,41,0.55)" strokeColor="rgba(255,255,255,0.6)" strokeWidth={1.5} zIndex={1} />
        ))}
        {plannedPath && plannedPath.length > 1 && (
          <Polyline testID="gassi-planned-route" coordinates={[...plannedPath]} strokeColor="rgba(255,255,255,0.85)" strokeWidth={4} lineDashPattern={[2, 10]} lineCap="round" zIndex={1} />
        )}
        {coords.length > 1 && <Polyline coordinates={coords} strokeColor={OUTLINE} strokeWidth={9} lineCap="round" lineJoin="round" zIndex={2} />}
        {coords.length > 1 && <Polyline testID="gassi-route" coordinates={coords} strokeColor={ACCENT} strokeWidth={5} lineCap="round" lineJoin="round" zIndex={3} />}
        {placed.map((m, i) => <MarkPin key={`${m.kind}-${m.t}-${i}`} mark={m} />)}
        {position && (
          <>
            <Circle center={{ latitude: position.lat, longitude: position.lng }} radius={9} fillColor="rgba(0,255,204,0.2)" strokeColor={ACCENT} strokeWidth={3} zIndex={6} />
            <Circle center={{ latitude: position.lat, longitude: position.lng }} radius={2.6} fillColor="#FFFFFF" strokeColor={ACCENT} strokeWidth={3} zIndex={7} />
          </>
        )}
      </MapView>
      <OfflineAttribution sources={offlineSources} online={isOnline} bottom={bottomInset + 4} />
      <View style={[s.controls, { top: topInset + 6 }]} pointerEvents="box-none">
        {(camera.paused || !camera.following) && (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={labels.recenter} onPress={() => { hapticTap(); camera.recenter(); }} activeOpacity={0.75} style={s.btn}>
            <Glass style={StyleSheet.absoluteFill} interactive fallbackStyle={s.btnFallback} />
            <Ionicons name="locate" size={19} color={ACCENT} />
          </TouchableOpacity>
        )}
        {extraControl}
      </View>
    </View>
  );
});

// Android: erst zeichnen lassen, dann einfrieren (sonst leer oder teuer bei jeder Kamerabewegung).
function MarkPin({ mark }: { mark: WalkMark }) {
  const [track, setTrack] = useState(true);
  useEffect(() => { const id = setTimeout(() => setTrack(false), 600); return () => clearTimeout(id); }, []);
  if (!RNMaps || mark.lat == null || mark.lng == null) return null;
  const Marker = RNMaps.Marker;
  return (
    <Marker coordinate={{ latitude: mark.lat, longitude: mark.lng }} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={track} zIndex={4}>
      <View style={[s.pin, mark.kind === 'poo' ? s.pinPoo : s.pinPee]}>
        <Text style={s.pinText}>{mark.kind === 'poo' ? '💩' : '💧'}</Text>
      </View>
    </Marker>
  );
}

const s = StyleSheet.create({
  fallback: { backgroundColor: '#0b1214', alignItems: 'center', justifyContent: 'center', gap: 8 },
  fallbackText: { color: '#7d8a87', fontSize: 13 },
  controls: { position: 'absolute', right: 14, gap: 10, alignItems: 'center' },
  btn: { width: 46, height: 46, borderRadius: 23, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  btnFallback: { backgroundColor: 'rgba(16,20,21,0.86)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', borderRadius: 23 },
  pin: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#04110F' },
  pinPee: { backgroundColor: '#d7f3ff' },
  pinPoo: { backgroundColor: '#f1e3d3' },
  pinText: { fontSize: 13 },
});
