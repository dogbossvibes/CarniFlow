import { memo, useEffect, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { MAPS_AVAILABLE, RNMaps } from '@/components/tracking/TrackMap';
import { boundsFromMap, type GeoBounds } from './model';

// ──────────────────────────────────────────────────────────────────────────
// Unsichtbare Karte hinter der Teilen-Vorschau: legt den Ausschnitt auf die
// gezeigten Routenteile, fotografiert sie (react-native-maps takeSnapshot, schon
// in der App, iOS und Android) und meldet Bild und Grenzen. Kein neues natives
// Modul. Ohne Karte, ohne Netz oder nach Zeitablauf: onResult(null), das Bild
// bleibt dann wie bisher ohne Karte. Zeichnet selbst nichts in das Teilen-Bild.
// ──────────────────────────────────────────────────────────────────────────

export interface MapShot { uri: string; bounds: GeoBounds }

const SETTLE_MS = 1600;
const TIMEOUT_MS = 12_000;

export const MapSnapshot = memo(function MapSnapshot({ coords, width, height, padding, onResult }: {
  coords: readonly { latitude: number; longitude: number }[];
  width: number;
  height: number;
  padding: { top: number; right: number; bottom: number; left: number };
  onResult: (shot: MapShot | null) => void;
}) {
  const mapRef = useRef<any>(null);
  const done = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const report = useRef(onResult);
  report.current = onResult;

  const finish = (shot: MapShot | null) => {
    if (done.current) return;
    done.current = true;
    report.current(shot);
  };

  useEffect(() => {
    timers.current.push(setTimeout(() => finish(null), TIMEOUT_MS));
    const list = timers.current;
    return () => { list.forEach(clearTimeout); done.current = true; };
  }, []);

  useEffect(() => { if (!MAPS_AVAILABLE || !RNMaps || coords.length < 2) finish(null); }, [coords.length]);
  if (!MAPS_AVAILABLE || !RNMaps || coords.length < 2) return null;

  const shoot = async () => {
    const map = mapRef.current;
    if (!map || done.current) return;
    try {
      const bounds = boundsFromMap(await map.getMapBoundaries());
      if (!bounds) { finish(null); return; }
      const b64: string = await map.takeSnapshot({ width, height, format: 'jpg', quality: 0.85, result: 'base64' });
      if (!b64) { finish(null); return; }
      finish({ uri: b64.startsWith('data:') ? b64 : `data:image/jpeg;base64,${b64}`, bounds });
    } catch {
      finish(null);
    }
  };

  const onReady = () => {
    const map = mapRef.current;
    if (!map) { finish(null); return; }
    // Rand in Punkten, auf iOS und Android gleich: react-native-maps rechnet auf Android
    // selbst in Pixel um (MapView.appendMapPadding). Hier nicht nochmals skalieren, sonst
    // wird der Rand grösser als die Karte.
    try {
      map.fitToCoordinates(coords, {
        edgePadding: { top: padding.top, right: padding.right, bottom: padding.bottom, left: padding.left },
        animated: false,
      });
    } catch { finish(null); return; }
    timers.current.push(setTimeout(() => { void shoot(); }, SETTLE_MS));
  };

  const MapView = RNMaps.default;
  const first = coords[0];
  return (
    <View style={[s.wrap, { width, height }]} pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <MapView
        ref={mapRef}
        testID="zughund-share-map"
        provider={RNMaps.PROVIDER_DEFAULT}
        style={StyleSheet.absoluteFill}
        // iOS: Apples Luftbild-Snapshots kommen seit 2026 oft leer (dunkelblau mit Logo) zurück
        // (Feldbefund 11.12., Apple-Forum 817840); die Standardkarte ist zuverlässig.
        mapType={Platform.OS === 'ios' ? 'standard' : 'satellite'}
        userInterfaceStyle="dark"
        showsUserLocation={false}
        showsCompass={false}
        showsScale={false}
        showsMyLocationButton={false}
        toolbarEnabled={false}
        pitchEnabled={false}
        rotateEnabled={false}
        scrollEnabled={false}
        zoomEnabled={false}
        onMapReady={onReady}
        initialRegion={{ latitude: first.latitude, longitude: first.longitude, latitudeDelta: 0.01, longitudeDelta: 0.01 }}
      />
    </View>
  );
});

const s = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, top: 0, overflow: 'hidden' },
});
