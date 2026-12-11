import { memo, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { MAPS_AVAILABLE, RNMaps } from '@/components/tracking/TrackMap';
import { boundsFromMap, type GeoBounds } from './model';
import { checkBlankPng } from './blankCheck';
import { captureError } from '@/lib/monitoring';

// ──────────────────────────────────────────────────────────────────────────
// Unsichtbare Karte hinter der Teilen-Vorschau: legt den Ausschnitt auf die
// gezeigten Routenteile, fotografiert sie (react-native-maps takeSnapshot, schon
// in der App, iOS und Android) und meldet Bild und Grenzen. Kein neues natives
// Modul. Ohne Karte, ohne Netz oder nach Zeitablauf: onResult(null), das Bild
// bleibt dann wie bisher ohne Karte. Zeichnet selbst nichts in das Teilen-Bild.
//
// Leere Karten abfangen (Feldbefund 11.12.: auf dem iPhone kam ein gleichmässig
// dunkelblaues Bild mit nur einer Beschriftung, auf dem Mac liefert derselbe
// Apple-Dienst echte Karten). Zu jedem Foto kommt ein winziges PNG; ist es fast
// einfarbig, wird nach einer Pause neu fotografiert und dann die nächste
// Kartenart versucht. Ist alles leer, kommt null (kein leeres Blau im Bild) und
// eine Meldung ohne Ortsdaten an die Fehlererkennung.
// ──────────────────────────────────────────────────────────────────────────

export interface MapShot { uri: string; bounds: GeoBounds }

const SETTLE_MS = 1600;
const RETRY_MS = 2500;
const TIMEOUT_MS = 25_000;
type MapKind = 'standard' | 'mutedStandard' | 'hybrid' | 'satellite';
/** Reihenfolge der Kartenarten je Plattform (erste = gewünschte). */
export const MAP_KINDS: Record<'ios' | 'android', readonly MapKind[]> = {
  ios: ['hybrid', 'standard', 'mutedStandard'],
  android: ['satellite', 'standard'],
};

export const MapSnapshot = memo(function MapSnapshot({ coords, width, height, padding, fit, onResult }: {
  coords: readonly { latitude: number; longitude: number }[];
  width: number;
  height: number;
  padding: { top: number; right: number; bottom: number; left: number };
  /**
   * Selbst berechneter Ausschnitt (fitBounds). iOS fotografiert genau diese Region,
   * unabhängig davon, ob die unsichtbare Karte schon ausgerichtet ist. Android richtet
   * die Karte weiter mit fitToCoordinates aus (dort fotografiert es die Ansicht).
   */
  fit?: { bounds: GeoBounds; region: { latitude: number; longitude: number; latitudeDelta: number; longitudeDelta: number } } | null;
  onResult: (shot: MapShot | null) => void;
}) {
  const mapRef = useRef<any>(null);
  const done = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const report = useRef(onResult);
  report.current = onResult;
  const ios = Platform.OS === 'ios';
  const kinds = MAP_KINDS[ios ? 'ios' : 'android'];
  const ownRegion = ios && fit ? fit : null;
  const [kindIdx, setKindIdx] = useState(0);
  const tries = useRef<{ kind: MapKind; modeShare: number; lumaStd: number }[]>([]);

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

  // Andere Kartenart gesetzt: kurz laden lassen, dann neu fotografieren.
  useEffect(() => {
    if (kindIdx === 0) return;
    const id = setTimeout(() => { void shoot(kindIdx, false); }, SETTLE_MS);
    timers.current.push(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- nur beim Wechsel der Kartenart
  }, [kindIdx]);

  useEffect(() => { if (!MAPS_AVAILABLE || !RNMaps || coords.length < 2) finish(null); }, [coords.length]);
  if (!MAPS_AVAILABLE || !RNMaps || coords.length < 2) return null;

  const nextKind = (idx: number) => {
    if (idx + 1 < kinds.length) { setKindIdx(idx + 1); return; }
    captureError(new Error('zughund-share-map-blank'), { scope: 'zughund-share-map', platform: Platform.OS, tries: tries.current });
    finish(null);
  };

  const shoot = async (idx: number, retried: boolean) => {
    const map = mapRef.current;
    if (!map || done.current) return;
    try {
      const bounds = ownRegion ? ownRegion.bounds : boundsFromMap(await map.getMapBoundaries());
      if (!bounds) { finish(null); return; }
      const region = ownRegion ? { region: ownRegion.region } : {};
      const raw: string = await map.takeSnapshot({ width, height, format: 'jpg', quality: 0.8, result: 'base64', ...region });
      // iOS bricht das base64 alle 64 Zeichen um; für die data:-URI ohne Zeilenumbrüche.
      const b64 = typeof raw === 'string' ? raw.replace(/\s+/g, '') : '';
      if (!b64) { finish(null); return; }
      // Prüfbild klein als PNG (JPEG lässt sich ohne natives Modul nicht lesen).
      let check: ReturnType<typeof checkBlankPng> = null;
      try {
        const small: string = await map.takeSnapshot({ width: 36, height: Math.max(36, Math.round((36 * height) / Math.max(1, width))), format: 'png', result: 'base64', ...region });
        check = small ? checkBlankPng(small, kinds[idx] === 'hybrid' || kinds[idx] === 'satellite') : null;
      } catch { check = null; }
      if (done.current) return;
      if (check?.blank) {
        tries.current.push({ kind: kinds[idx], modeShare: Math.round(check.stats.modeShare * 100) / 100, lumaStd: Math.round(check.stats.lumaStd * 10) / 10 });
        if (!retried) timers.current.push(setTimeout(() => { void shoot(idx, true); }, RETRY_MS));
        else nextKind(idx);
        return;
      }
      // Musste ausgewichen werden: einmal melden (ohne Ortsdaten), damit klar wird, was das Gerät liefert.
      if (tries.current.length > 0) {
        captureError(new Error('zughund-share-map-fallback'), {
          scope: 'zughund-share-map-fallback', platform: Platform.OS, used: kinds[idx], tries: tries.current,
          usedStats: check ? { modeShare: Math.round(check.stats.modeShare * 100) / 100, lumaStd: Math.round(check.stats.lumaStd * 10) / 10 } : null,
        });
      }
      finish({ uri: b64.startsWith('data:') ? b64 : `data:image/jpeg;base64,${b64}`, bounds });
    } catch {
      finish(null);
    }
  };

  const onReady = () => {
    const map = mapRef.current;
    if (!map) { finish(null); return; }
    if (ownRegion) {
      // iOS: Region steht schon (initialRegion + Schnappschuss-Region), nur Kacheln laden lassen.
      timers.current.push(setTimeout(() => { void shoot(0, false); }, SETTLE_MS));
      return;
    }
    // Rand in Punkten, auf iOS und Android gleich: react-native-maps rechnet auf Android
    // selbst in Pixel um (MapView.appendMapPadding). Hier nicht nochmals skalieren, sonst
    // wird der Rand grösser als die Karte.
    try {
      map.fitToCoordinates(coords, {
        edgePadding: { top: padding.top, right: padding.right, bottom: padding.bottom, left: padding.left },
        animated: false,
      });
    } catch { finish(null); return; }
    timers.current.push(setTimeout(() => { void shoot(0, false); }, SETTLE_MS));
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
        // Kartenart nach MAP_KINDS; bei leerem Bild die nächste (siehe oben).
        mapType={kinds[kindIdx]}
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
        initialRegion={ownRegion ? ownRegion.region : { latitude: first.latitude, longitude: first.longitude, latitudeDelta: 0.01, longitudeDelta: 0.01 }}
      />
    </View>
  );
});

const s = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, top: 0, overflow: 'hidden' },
});
