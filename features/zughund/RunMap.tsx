import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MAPS_AVAILABLE, RNMaps } from '@/components/tracking/TrackMap';
import { OfflineAttribution, OfflineTileLayers, useIsOnline, useOfflineLayerSources } from '@/features/offline-maps/OfflineTileLayer';
import { PACE_BAND_COLORS, type BandLine, type MapCoord } from './live';

// ──────────────────────────────────────────────────────────────────────────
// Karte in der Auswertung eines Zughund-Laufs: Route nach Tempo eingefärbt (wie im
// Live-Lauf), km-Steine, Start, beim Abspielen oder Ziehen im Tempo-Verlauf ein
// Punkt an der Stelle. Reine Darstellung, liest nur die gespeicherte Route.
// ──────────────────────────────────────────────────────────────────────────

const OUTLINE = 'rgba(4,17,15,0.55)';

export const RunMap = memo(function RunMap({ lines, fitCoords, kms, start, marker, unavailable }: {
  lines: readonly BandLine[];
  fitCoords: readonly MapCoord[];
  kms: readonly ({ km: number } & MapCoord)[];
  start: MapCoord | null;
  marker: MapCoord | null;
  unavailable: string;
}) {
  const mapRef = useRef<any>(null);
  const [ready, setReady] = useState(false);
  const fitted = useRef(false);
  const offlineSources = useOfflineLayerSources();
  const isOnline = useIsOnline(offlineSources.length > 0);

  useEffect(() => {
    if (!ready || fitted.current || fitCoords.length < 2 || !mapRef.current) return;
    fitted.current = true;
    mapRef.current.fitToCoordinates(fitCoords, { edgePadding: { top: 40, right: 34, bottom: 34, left: 34 }, animated: false });
  }, [ready, fitCoords]);

  const initial = useMemo(() => fitCoords[0] ?? start ?? { latitude: 47.3769, longitude: 8.5417 }, [fitCoords, start]);

  if (!MAPS_AVAILABLE || !RNMaps) {
    return (
      <View style={[StyleSheet.absoluteFill, s.fallback]}>
        <Ionicons name="map-outline" size={28} color="#7d8a87" />
        <Text style={s.fallbackText}>{unavailable}</Text>
      </View>
    );
  }
  const MapView = RNMaps.default, Polyline = RNMaps.Polyline, Marker = RNMaps.Marker;
  return (
    <View style={StyleSheet.absoluteFill}>
      <MapView
        ref={mapRef}
        testID="zughund-run-map"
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
        {lines.map((l, i) => (
          <Polyline key={`o${i}`} coordinates={l.coords} strokeColor={OUTLINE} strokeWidth={8} lineCap="round" lineJoin="round" zIndex={1} />
        ))}
        {lines.map((l, i) => (
          <Polyline key={`l${i}`} testID={`zughund-run-band-${l.band}`} coordinates={l.coords} strokeColor={PACE_BAND_COLORS[l.band]} strokeWidth={4.5} lineCap="round" lineJoin="round" zIndex={2} />
        ))}
        {kms.map(k => <FrozenMarker key={`km${k.km}`} coordinate={{ latitude: k.latitude, longitude: k.longitude }}><View style={s.km}><Text style={s.kmText}>{k.km}</Text></View></FrozenMarker>)}
        {start && <FrozenMarker coordinate={start}><View style={s.start} /></FrozenMarker>}
        {marker && (
          <Marker coordinate={marker} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false} zIndex={5}>
            <View style={s.dot} />
          </Marker>
        )}
      </MapView>
      <OfflineAttribution sources={offlineSources} online={isOnline} bottom={4} />
    </View>
  );
});

// Eigene Marker-Ansicht: auf Android erst zeichnen lassen, dann einfrieren.
function FrozenMarker({ coordinate, children }: { coordinate: MapCoord; children: React.ReactNode }) {
  const [track, setTrack] = useState(true);
  useEffect(() => { const id = setTimeout(() => setTrack(false), 600); return () => clearTimeout(id); }, []);
  if (!RNMaps) return null;
  const Marker = RNMaps.Marker;
  return <Marker coordinate={coordinate} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={track} zIndex={3}>{children}</Marker>;
}

const s = StyleSheet.create({
  fallback: { backgroundColor: '#0b1214', alignItems: 'center', justifyContent: 'center', gap: 8 },
  fallbackText: { color: '#7d8a87', fontSize: 13 },
  km: { minWidth: 22, height: 22, paddingHorizontal: 4, borderRadius: 11, backgroundColor: '#0b1513', borderWidth: 2, borderColor: '#00FFCC', alignItems: 'center', justifyContent: 'center' },
  kmText: { color: '#fff', fontSize: 11, fontWeight: '900' },
  start: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#fff', borderWidth: 3, borderColor: '#04110F' },
  dot: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff', borderWidth: 4, borderColor: '#00FFCC' },
});
