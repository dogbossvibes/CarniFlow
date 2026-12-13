import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MAPS_AVAILABLE, RNMaps } from '@/components/tracking/TrackMap';
import { Glass } from '@/components/ui/Glass';
import { OfflineAttribution, OfflineTileLayers, useIsOnline, useOfflineLayerSources } from '@/features/offline-maps/OfflineTileLayer';
import { useSmartTrackCamera } from '@/features/tracking/hooks/useSmartTrackCamera';
import { hapticTap } from '@/features/tracking/utils/haptics';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import {
  headingCone, headingDeg, kmMarkers, PACE_BAND_COLORS, paceBandLines, POSITION_RING_COLOR, POSITION_RING_PAUSED, PULSE_MS, pulseRings,
} from './live';
import type { Fix } from './model';
import type { LatLng } from '@/features/route-plans/model';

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
// • Position: türkiser Ring flach auf der Karte (Kartenkreis in Metern, kippt in 3D
//   mit), pulsiert nach aussen, Lichtkegel in Laufrichtung. In der Pause grau und
//   ruhig; bei «Bewegung reduzieren» und im Hintergrund kein Puls.
// Reine Darstellung: kein Einfluss auf Aufnahme oder Daten.
// ──────────────────────────────────────────────────────────────────────────

const FALLBACK = { latitude: 47.3769, longitude: 8.5417 };
const OUTLINE = 'rgba(4,17,15,0.55)';

export const ZughundLiveMap = memo(function ZughundLiveMap({ points, topInset, bottomInset, labels, paused = false, extraControl, plannedPath }: {
  points: readonly Fix[];
  /** Freiwillig geplante Strecke: weisse gestrichelte Linie unter der echten Spur (nur Orientierung). */
  plannedPath?: readonly LatLng[] | null;
  paused?: boolean;
  /** Zusätzlicher runder Knopf unten in der Knopfspalte (z. B. Musik). */
  extraControl?: ReactNode;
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
  const heading = useMemo(() => headingDeg(points), [points]);
  const cone = useMemo(() => (position && heading != null && !paused ? headingCone(position, heading) : null), [position, heading, paused]);

  // Puls etwa 10-mal pro Sekunde, nur im Vordergrund und ohne «Bewegung reduzieren».
  const reduceMotion = useReduceMotion();
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', st => setActive(st === 'active'));
    return () => sub.remove();
  }, []);
  const pulsing = !!position && !paused && !reduceMotion && active;
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    if (!pulsing) return;
    const t0 = Date.now();
    const id = setInterval(() => setPhase(((Date.now() - t0) % PULSE_MS) / PULSE_MS), 100);
    return () => clearInterval(id);
  }, [pulsing]);
  const ringColor = paused ? POSITION_RING_PAUSED : POSITION_RING_COLOR;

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
        showsUserLocation={!position}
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
        {plannedPath && plannedPath.length > 1 && (
          <Polyline testID="zughund-planned-route" coordinates={[...plannedPath]} strokeColor="rgba(255,255,255,0.85)" strokeWidth={4} lineDashPattern={[2, 10]} lineCap="round" zIndex={0} />
        )}
        {/* Apple Maps ordnet Linien nach Reihenfolge: zuerst alle Konturen, dann die Farben. */}
        {lines.map((l, i) => (
          <Polyline key={`o${i}`} coordinates={l.coords} strokeColor={OUTLINE} strokeWidth={9} lineCap="round" lineJoin="round" zIndex={1} />
        ))}
        {lines.map((l, i) => (
          <Polyline key={`l${i}`} testID={`zughund-band-${l.band}`} coordinates={l.coords} strokeColor={PACE_BAND_COLORS[l.band]} strokeWidth={5} lineCap="round" lineJoin="round" zIndex={2} />
        ))}
        {kms.map(k => <KmStone key={k.km} km={k.km} coordinate={{ latitude: k.latitude, longitude: k.longitude }} />)}
        {position && (
          <PositionRing center={{ latitude: position.lat, longitude: position.lng }} color={ringColor} cone={cone}
            pulses={pulsing ? pulseRings(phase) : []} />
        )}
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
        {extraControl}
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

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a))})`;
}

// Ring, Puls und Lichtkegel als Kartenflächen: liegen am Boden und kippen mit der 3D-Ansicht.
function PositionRing({ center, color, cone, pulses }: {
  center: { latitude: number; longitude: number };
  color: string;
  cone: { latitude: number; longitude: number }[] | null;
  pulses: { radiusM: number; opacity: number }[];
}) {
  if (!RNMaps) return null;
  const Circle = RNMaps.Circle, Polygon = RNMaps.Polygon;
  return (
    <>
      {cone && <Polygon coordinates={cone} fillColor={hexA(color, 0.2)} strokeColor="transparent" strokeWidth={0} zIndex={4} />}
      {pulses.map((p, i) => (
        <Circle key={`p${i}`} center={center} radius={p.radiusM} fillColor="transparent" strokeColor={hexA(color, p.opacity)} strokeWidth={3} zIndex={5} />
      ))}
      <Circle center={center} radius={9} fillColor={hexA(color, 0.18)} strokeColor={hexA(color, 0.9)} strokeWidth={3} zIndex={6} />
      <Circle center={center} radius={2.6} fillColor="#FFFFFF" strokeColor={color} strokeWidth={3} zIndex={7} />
    </>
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
