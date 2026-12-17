import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MAPS_AVAILABLE, RNMaps } from '@/components/tracking/TrackMap';
import { OfflineAttribution, OfflineTileLayers, useIsOnline, useOfflineLayerSources } from '@/features/offline-maps/OfflineTileLayer';
import type { HomeZone } from '@/features/home-zone/zones';
import type { RouteTuple, WalkMark } from './model';

// ──────────────────────────────────────────────────────────────────────────
// Karte eines gespeicherten Spaziergangs (17.12.): zeigt genau die gespeicherte Route
// (Teilstücke getrennt, wo die Heimzone ausgeschnitten ist), Pipi/Kot, Start und Ende.
// Heimzonen nur als Hinweis, wo nichts gespeichert wird. Reine Darstellung, nur lesend.
// ──────────────────────────────────────────────────────────────────────────

const ACCENT = '#00FFCC';
const OUTLINE = 'rgba(4,17,15,0.55)';
type Coord = { latitude: number; longitude: number };

export const WalkMap = memo(function WalkMap({ route, marks, zones, unavailable }: {
  route: readonly (readonly RouteTuple[])[];
  marks: readonly WalkMark[];
  zones: readonly HomeZone[];
  unavailable: string;
}) {
  const mapRef = useRef<any>(null);
  const [ready, setReady] = useState(false);
  const fitted = useRef(false);
  const offlineSources = useOfflineLayerSources();
  const isOnline = useIsOnline(offlineSources.length > 0);
  const lines = useMemo(() => route.filter(seg => seg.length >= 2)
    .map(seg => seg.map(([lat, lng]) => ({ latitude: lat, longitude: lng }))), [route]);
  const fitCoords = useMemo(() => lines.flat(), [lines]);
  const start = fitCoords[0] ?? null;
  const end = fitCoords[fitCoords.length - 1] ?? null;
  const placed = useMemo(() => marks.filter(m => m.lat != null && m.lng != null), [marks]);

  useEffect(() => {
    if (!ready || fitted.current || fitCoords.length < 2 || !mapRef.current) return;
    fitted.current = true;
    mapRef.current.fitToCoordinates(fitCoords, { edgePadding: { top: 44, right: 34, bottom: 34, left: 34 }, animated: false });
  }, [ready, fitCoords]);

  if (!MAPS_AVAILABLE || !RNMaps) {
    return (
      <View style={[StyleSheet.absoluteFill, s.fallback]}>
        <Ionicons name="map-outline" size={28} color="#7d8a87" />
        <Text style={s.fallbackText}>{unavailable}</Text>
      </View>
    );
  }
  const MapView = RNMaps.default, Polyline = RNMaps.Polyline, Circle = RNMaps.Circle;
  const initial = start ?? { latitude: 47.3769, longitude: 8.5417 };
  return (
    <View style={StyleSheet.absoluteFill}>
      <MapView
        ref={mapRef}
        testID="gassi-walk-map"
        provider={RNMaps.PROVIDER_DEFAULT}
        style={StyleSheet.absoluteFill}
        mapType="hybrid"
        showsUserLocation={false}
        showsCompass={false}
        showsMyLocationButton={false}
        showsScale={false}
        toolbarEnabled={false}
        onMapReady={() => setReady(true)}
        initialRegion={{ ...initial, latitudeDelta: 0.01, longitudeDelta: 0.01 }}
      >
        <OfflineTileLayers UrlTile={RNMaps.UrlTile} sources={offlineSources} online={isOnline} />
        {zones.map(z => (
          <Circle key={z.id} center={{ latitude: z.lat, longitude: z.lng }} radius={z.radiusM}
            fillColor="rgba(29,38,41,0.55)" strokeColor="rgba(255,255,255,0.6)" strokeWidth={1.5} zIndex={1} />
        ))}
        {lines.map((c, i) => <Polyline key={`o${i}`} coordinates={c} strokeColor={OUTLINE} strokeWidth={8} lineCap="round" lineJoin="round" zIndex={2} />)}
        {lines.map((c, i) => <Polyline key={`l${i}`} testID="gassi-walk-route" coordinates={c} strokeColor={ACCENT} strokeWidth={4.5} lineCap="round" lineJoin="round" zIndex={3} />)}
        {placed.map((m, i) => (
          <Frozen key={`${m.kind}-${m.t}-${i}`} coordinate={{ latitude: m.lat as number, longitude: m.lng as number }}>
            <View style={[s.pin, m.kind === 'poo' ? s.pinPoo : s.pinPee]}><Text style={s.pinText}>{m.kind === 'poo' ? '💩' : '💧'}</Text></View>
          </Frozen>
        ))}
        {start && <Frozen coordinate={start}><View style={s.start} /></Frozen>}
        {end && fitCoords.length > 1 && <Frozen coordinate={end}><View style={s.end} /></Frozen>}
      </MapView>
      <OfflineAttribution sources={offlineSources} online={isOnline} bottom={4} />
    </View>
  );
});

// Android: erst zeichnen lassen, dann einfrieren (sonst leer oder teuer).
function Frozen({ coordinate, children }: { coordinate: Coord; children: ReactNode }) {
  const [track, setTrack] = useState(true);
  useEffect(() => { const id = setTimeout(() => setTrack(false), 600); return () => clearTimeout(id); }, []);
  if (!RNMaps) return null;
  const Marker = RNMaps.Marker;
  return <Marker coordinate={coordinate} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={track} zIndex={4}>{children}</Marker>;
}

const s = StyleSheet.create({
  fallback: { backgroundColor: '#0b1214', alignItems: 'center', justifyContent: 'center', gap: 8 },
  fallbackText: { color: '#7d8a87', fontSize: 13 },
  start: { width: 14, height: 14, borderRadius: 7, backgroundColor: '#fff', borderWidth: 3, borderColor: '#04110F' },
  end: { width: 16, height: 16, borderRadius: 8, backgroundColor: ACCENT, borderWidth: 3, borderColor: '#04110F' },
  pin: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#04110F' },
  pinPee: { backgroundColor: '#d7f3ff' },
  pinPoo: { backgroundColor: '#f1e3d3' },
  pinText: { fontSize: 12 },
});
