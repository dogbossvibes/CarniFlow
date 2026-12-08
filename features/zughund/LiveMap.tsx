import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MAPS_AVAILABLE, RNMaps } from '@/components/tracking/TrackMap';
import { Glass } from '@/components/ui/Glass';
import { OfflineAttribution, OfflineTileLayers, useIsOnline, useOfflineLayerSources } from '@/features/offline-maps/OfflineTileLayer';
import { useSmartTrackCamera } from '@/features/tracking/hooks/useSmartTrackCamera';
import { hapticTap } from '@/features/tracking/utils/haptics';
import { kmMarkers, PACE_BAND_COLORS, paceBandLines } from './live';
import type { Fix } from './model';

// ──────────────────────────────────────────────────────────────────────────
// Vollbild-Karte des Zughund-Laufs.
//
// • Kamera in Laufrichtung, standardmässig in 3D geneigt. Nutzt den bestehenden
//   Kamera-Controller der Fährte (useSmartTrackCamera) nur lesend; die Fährten-
//   Karte selbst bleibt unverändert.
// • Route nach Tempo eingefärbt (eine Linie je Stufe, iOS und Android gleich),
//   km-Steine an jedem vollen Kilometer.
// • `bottomInset`: Höhe des Panels. Über mapPadding liegt die Position immer im
//   sichtbaren Teil, auch die Karten-Quellenangabe bleibt sichtbar.
// Reine Darstellung: kein Einfluss auf Aufnahme oder Daten.
// ──────────────────────────────────────────────────────────────────────────

const FALLBACK = { latitude: 47.3769, longitude: 8.5417 };
const OUTLINE = 'rgba(4,17,15,0.55)';

export const ZughundLiveMap = memo(function ZughundLiveMap({ points, topInset, bottomInset, labels }: {
  points: readonly Fix[];
  topInset: number;
  bottomInset: number;
  labels: { unavailable: string; to3d: string; to2d: string; heading: string; north: string; recenter: string };
}) {
  const mapRef = useRef<any>(null);
  const [ready, setReady] = useState(false);
  const offlineSources = useOfflineLayerSources();
  const isOnline = useIsOnline(offlineSources.length > 0);

  const last = points[points.length - 1] ?? null;
  const position = useMemo(() => (last ? { lat: last.lat, lng: last.lng } : null), [last]);
  // Die Linien ändern sich nur mit neuen Punkten, nicht mit jeder Uhr-Sekunde.
  const lines = useMemo(() => paceBandLines(points), [points]);
  const kms = useMemo(() => kmMarkers(points), [points]);

  const camera = useSmartTrackCamera({ position, enabled: ready, initialPitched: true, initialMode: 'heading' });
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
  const MapView = RNMaps.default, Polyline = RNMaps.Polyline;
  const initial = position ?? { lat: FALLBACK.latitude, lng: FALLBACK.longitude };

  return (
    <View style={StyleSheet.absoluteFill}>
      <MapView
        ref={mapRef}
        testID="zughund-live-map"
        provider={RNMaps.PROVIDER_DEFAULT}
        style={StyleSheet.absoluteFill}
        mapType="hybrid"
        showsUserLocation
        showsCompass={false}
        showsMyLocationButton={false}
        showsScale={false}
        showsBuildings
        pitchEnabled
        rotateEnabled
        mapPadding={{ top: topInset, right: 0, bottom: bottomInset, left: 0 }}
        onMapReady={() => setReady(true)}
        onPanDrag={() => camera.onUserGesture()}
        initialRegion={{ latitude: initial.lat, longitude: initial.lng, latitudeDelta: 0.004, longitudeDelta: 0.004 }}
      >
        <OfflineTileLayers UrlTile={RNMaps.UrlTile} sources={offlineSources} online={isOnline} />
        {/* Apple Maps ordnet Linien nach Reihenfolge: zuerst alle Konturen, dann die Farben. */}
        {lines.map((l, i) => (
          <Polyline key={`o${i}`} coordinates={l.coords} strokeColor={OUTLINE} strokeWidth={9} lineCap="round" lineJoin="round" zIndex={1} />
        ))}
        {lines.map((l, i) => (
          <Polyline key={`l${i}`} testID={`zughund-band-${l.band}`} coordinates={l.coords} strokeColor={PACE_BAND_COLORS[l.band]} strokeWidth={5} lineCap="round" lineJoin="round" zIndex={2} />
        ))}
        {kms.map(k => <KmStone key={k.km} km={k.km} coordinate={{ latitude: k.latitude, longitude: k.longitude }} />)}
      </MapView>
      <OfflineAttribution sources={offlineSources} online={isOnline} bottom={bottomInset + 4} />

      <View style={[s.controls, { top: topInset + 6 }]} pointerEvents="box-none">
        <MapButton label={camera.pitched ? labels.to2d : labels.to3d} onPress={() => { hapticTap(); camera.togglePitch(); }}>
          <Text style={[s.btnText, camera.pitched && s.btnTextOn]}>{camera.pitched ? '3D' : '2D'}</Text>
        </MapButton>
        <MapButton label={camera.mode === 'north' ? labels.heading : labels.north}
          onPress={() => { hapticTap(); camera.setMode(camera.mode === 'north' ? 'heading' : 'north'); }}>
          <Ionicons name={camera.mode === 'north' ? 'compass-outline' : 'navigate'} size={18} color={camera.mode === 'north' ? '#fff' : '#00FFCC'} />
        </MapButton>
        {(camera.paused || !camera.following) && (
          <MapButton label={labels.recenter} onPress={() => { hapticTap(); camera.recenter(); }}>
            <Ionicons name="locate" size={19} color="#00FFCC" />
          </MapButton>
        )}
      </View>
    </View>
  );
});

function MapButton({ label, onPress, children }: { label: string; onPress: () => void; children: ReactNode }) {
  return (
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} onPress={onPress} activeOpacity={0.75} style={s.btn}>
      <Glass style={StyleSheet.absoluteFill} interactive fallbackStyle={s.btnFallback} />
      {children}
    </TouchableOpacity>
  );
}

// Eigene Marker-Ansicht: auf Android erst zeichnen lassen, dann einfrieren (sonst bleibt sie leer
// oder kostet bei jedem Kamera-Schritt Leistung).
function KmStone({ km, coordinate }: { km: number; coordinate: { latitude: number; longitude: number } }) {
  const [track, setTrack] = useState(true);
  useEffect(() => { const id = setTimeout(() => setTrack(false), 600); return () => clearTimeout(id); }, []);
  if (!RNMaps) return null;
  const Marker = RNMaps.Marker;
  return (
    <Marker coordinate={coordinate} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={track} zIndex={3}>
      <View style={s.km}><Text style={s.kmText}>{km}</Text></View>
    </Marker>
  );
}

const s = StyleSheet.create({
  fallback: { backgroundColor: '#0b1214', alignItems: 'center', justifyContent: 'center', gap: 8 },
  fallbackText: { color: '#7d8a87', fontSize: 13 },
  controls: { position: 'absolute', right: 14, gap: 10, alignItems: 'center' },
  btn: { width: 46, height: 46, borderRadius: 23, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  btnFallback: { backgroundColor: 'rgba(16,20,21,0.86)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', borderRadius: 23 },
  btnText: { color: '#fff', fontSize: 13, fontWeight: '900' },
  btnTextOn: { color: '#00FFCC' },
  km: { minWidth: 24, height: 24, paddingHorizontal: 5, borderRadius: 12, backgroundColor: '#FFFFFF', borderWidth: 2, borderColor: '#04110F', alignItems: 'center', justifyContent: 'center' },
  kmText: { color: '#04110F', fontSize: 12, fontWeight: '900' },
});
