import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { C } from '@/constants/colors';
import type { GeoPoint, GroundBarrier, GroundField } from '@/features/tracking-exchange/groups/groundService';
import { defaultTileSource, loadLeaflet, TILE_SOURCES, type Leaflet, type LeafletGroup, type LeafletLayer, type LeafletMap, type TileSource } from '@/features/web/leaflet';
import { useWebT } from '@/features/web/webI18n';
import { useExamGroundT } from './groundI18n';
import { fieldColor } from './groundPlan';
import { edgeMidpoints } from './groundEdit';
import type { GroundMapApi } from './GroundMap';

// Browser-Gegenstück zu GroundMap.tsx (gleiche Props). Leaflet mit swisstopo/basemap.de statt der nativen Karte.
export { fieldColor };
const BARRIER_COLOR = '#FF5A5A';
const ll = (p: GeoPoint): [number, number] => [p.lat, p.lng];
const centroid = (ps: GeoPoint[]): GeoPoint | null => (ps.length ? { lat: ps.reduce((a, p) => a + p.lat, 0) / ps.length, lng: ps.reduce((a, p) => a + p.lng, 0) / ps.length } : null);
const escapeHtml = (v: string) => v.replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);
const dot = (L: Leaflet, color: string, size = 14) => L.divIcon({
  className: '', iconSize: [size, size], iconAnchor: [size / 2, size / 2],
  html: `<span style="display:block;width:${size}px;height:${size}px;border-radius:50%;background:${color};border:2px solid #000;box-sizing:border-box"></span>`,
});

type Props = {
  outline: GeoPoint[]; fields: GroundField[]; selected?: string | null;
  onAdd?: (p: GeoPoint) => void; onMove?: (index: number, p: GeoPoint) => void; onSelect?: (fieldId: string) => void;
  barriers?: GroundBarrier[]; pending?: GeoPoint[]; access?: GeoPoint | null; height?: number;
  /** Arbeitsfläche im Browser: Karte füllt den Platz, eigene Bedienelemente liegen darüber. */
  fill?: boolean; overlay?: ReactNode; drawCursor?: boolean; baseLayer?: TileSource;
  /** Eckpunkt gewählt (Menü an der Karte), löschen, nach Ecke einfügen. */
  activePoint?: number | null; onPointSelect?: (index: number | null) => void;
  onRemove?: (index: number) => void; onInsert?: (after: number, p: GeoPoint) => void;
  onReady?: (api: GroundMapApi) => void;
};
export type { GroundMapApi } from './GroundMap';

export function GroundMap(props: Props) {
  const { outline, fields, selected, onAdd, onMove, onSelect, barriers = [], pending = [], access = null, height } = props;
  const { fill, overlay, drawCursor, baseLayer, activePoint = null, onPointSelect, onRemove, onInsert, onReady } = props;
  const t = useExamGroundT(), w = useWebT();
  // Übersetzer sind pro Render neu; Karte nur bei echten Datenänderungen neu zeichnen.
  const tr = useRef({ t, w });
  const menuOpen = useRef(false);
  useEffect(() => { tr.current = { t, w }; menuOpen.current = activePoint !== null; });
  const host = useRef<HTMLDivElement>(null);
  const lib = useRef<Leaflet | null>(null), map = useRef<LeafletMap | null>(null), layer = useRef<LeafletGroup | null>(null);
  const handlers = useRef({ onAdd, onMove, onSelect, onPointSelect, onRemove, onInsert });
  const bases = useRef<Partial<Record<TileSource, LeafletLayer>>>({}), shownBase = useRef<TileSource | null>(null);
  const [, setTick] = useState(0);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0), [issue, setIssue] = useState(false);
  const all = outline.length ? outline : fields.flatMap(f => f.polygon);
  const [initial] = useState(() => all[0]);

  useEffect(() => { handlers.current = { onAdd, onMove, onSelect, onPointSelect, onRemove, onInsert }; }, [onAdd, onMove, onSelect, onPointSelect, onRemove, onInsert]);

  const fit = () => {
    if (all.length) map.current?.fitBounds(all.map(ll), { padding: [40, 40], animate: true });
  };

  // Karte einmal anlegen; Zeichnen verschiebt die Kamera nicht.
  useEffect(() => {
    let alive = true;
    loadLeaflet().then(L => {
      if (!alive || !host.current) return;
      lib.current = L;
      const m = L.map(host.current, { zoomControl: !fill, attributionControl: true, doubleClickZoom: !fill });
      bases.current = {
        chImage: L.tileLayer(TILE_SOURCES.chImage.url, { ...TILE_SOURCES.chImage.options }),
        chMap: L.tileLayer(TILE_SOURCES.chMap.url, { ...TILE_SOURCES.chMap.options }),
        deMap: L.tileLayer(TILE_SOURCES.deMap.url, { ...TILE_SOURCES.deMap.options }),
      };
      const base = {
        [w('layerChImage')]: L.tileLayer(TILE_SOURCES.chImage.url, { ...TILE_SOURCES.chImage.options }),
        [w('layerChMap')]: L.tileLayer(TILE_SOURCES.chMap.url, { ...TILE_SOURCES.chMap.options }),
        [w('layerDeMap')]: L.tileLayer(TILE_SOURCES.deMap.url, { ...TILE_SOURCES.deMap.options }),
      };
      const first = baseLayer ?? defaultTileSource(initial);
      if (fill) { bases.current[first]?.addTo(m); shownBase.current = first; }
      else {
        base[w(first === 'chImage' ? 'layerChImage' : 'layerDeMap')].addTo(m);
        L.control.layers(base, undefined, { collapsed: true }).addTo(m);
      }
      layer.current = L.layerGroup().addTo(m) as LeafletGroup;
      // Ohne Gelände zeigt die Arbeitsfläche die ganze Schweiz; gezielt geht es über die Ortssuche.
      if (!initial && fill) m.setView([46.8, 8.23], 8);
      else m.setView([initial?.lat ?? 47.3769, initial?.lng ?? 8.5417], 17);
      m.on('click', e => { handlers.current.onPointSelect?.(null); handlers.current.onAdd?.({ lat: e.latlng.lat, lng: e.latlng.lng }); });
      // Punkt-Menü wandert mit der Karte mit.
      m.on('move', () => { if (menuOpen.current) setTick(x => x + 1); });
      m.on('zoomend', () => { if (menuOpen.current) setTick(x => x + 1); });
      map.current = m;
      setState('ready');
    }).catch(() => { if (alive) setState('failed'); });
    return () => { alive = false; map.current?.remove(); map.current = null; layer.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  useEffect(() => {
    const m = map.current;
    if (state !== 'ready' || !m || !fill || !baseLayer || shownBase.current === baseLayer) return;
    if (shownBase.current) bases.current[shownBase.current]?.remove?.();
    bases.current[baseLayer]?.addTo(m); shownBase.current = baseLayer;
  }, [state, fill, baseLayer]);

  useEffect(() => {
    const el = map.current?.getContainer?.();
    if (state === 'ready' && el) el.style.cursor = drawCursor ? 'crosshair' : '';
  }, [state, drawCursor]);

  const fitted = useRef(false);
  useEffect(() => {
    // Nur beim Öffnen auf das vorhandene Gelände zoomen. Beim Zeichnen springt die Karte nicht mehr
    // (früher zoomte sie nach dem ersten Klick auf die höchste Stufe).
    if (state !== 'ready' || fitted.current) return;
    fitted.current = true;
    if (all.length >= 3) fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // Inhalte bei jeder Änderung neu zeichnen.
  useEffect(() => {
    const L = lib.current, group = layer.current;
    const { t, w } = tr.current;
    if (state !== 'ready' || !L || !group) return;
    group.clearLayers();
    if (outline.length >= 3) L.polygon(outline.map(ll), { color: '#FFFFFF', weight: 2, fillOpacity: 0.08, interactive: false }).addTo(group);
    if (outline.length === 2) L.polyline(outline.map(ll), { color: '#FFFFFF', weight: 2, dashArray: '6 4', interactive: false }).addTo(group);
    fields.forEach((f, i) => {
      const on = f.fieldId === selected;
      const poly = L.polygon(f.polygon.map(ll), {
        color: fieldColor(i), weight: on ? 4 : 2, fillColor: on ? '#00FFCC' : '#000000', fillOpacity: on ? 0.25 : 0.15,
        interactive: !!onSelect, bubblingMouseEvents: !onSelect,
      }).addTo(group);
      if (onSelect) poly.on('click', () => handlers.current.onSelect?.(f.fieldId));
      const c = centroid(f.polygon);
      if (c) L.marker(ll(c), { interactive: false, keyboard: false, icon: L.divIcon({ className: '', iconSize: [40, 24], iconAnchor: [20, 12],
        html: `<span style="display:block;text-align:center;font:800 18px system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #000">${escapeHtml(f.label)}</span>` }) }).addTo(group);
      if (f.start) L.marker(ll(f.start), { icon: dot(L, fieldColor(i)), title: t('field', { label: f.label }) }).addTo(group);
      if (f.sketch) {
        L.polyline(f.sketch.points.map(ll), { color: fieldColor(i), weight: 3, dashArray: '8 6', interactive: false }).addTo(group);
        f.sketch.articles.forEach((a, k) => L.marker(ll(a), { icon: dot(L, C.warning, 12), title: `${t('field', { label: f.label })} · ${k + 1}` }).addTo(group));
      }
    });
    barriers.forEach(b => L.polyline(b.points.map(ll), { color: BARRIER_COLOR, weight: 4, interactive: false }).addTo(group));
    if (pending.length >= 2) L.polyline(pending.map(ll), { color: BARRIER_COLOR, weight: 3, dashArray: '4 4', interactive: false }).addTo(group);
    pending.forEach(p => L.marker(ll(p), { icon: dot(L, BARRIER_COLOR, 10), interactive: false }).addTo(group));
    if (access) L.marker(ll(access), { icon: dot(L, '#7AA2FF', 16), title: t('modeAccess') }).addTo(group);
    if (onMove) outline.forEach((p, i) => {
      const on = activePoint === i;
      const mk = L.marker(ll(p), { icon: dot(L, on ? '#00FFCC' : '#FFFFFF', on ? 20 : 16), draggable: true, autoPan: true, title: w('ptTitle', { n: i + 1, m: outline.length }) })
        .on('dragend', e => { const q = e.target.getLatLng(); handlers.current.onMove?.(i, { lat: q.lat, lng: q.lng }); });
      if (onPointSelect) mk.on('click', () => handlers.current.onPointSelect?.(i));
      if (onRemove) mk.on('contextmenu', e => { e.originalEvent?.preventDefault?.(); handlers.current.onRemove?.(i); });
      mk.addTo(group);
    });
    // Zwischenpunkte: anklicken oder ziehen fügt eine neue Ecke ein.
    if (onMove && onInsert) edgeMidpoints(outline).forEach(({ after, p }) => {
      L.marker(ll(p), { icon: L.divIcon({ className: '', iconSize: [12, 12], iconAnchor: [6, 6],
        html: '<span style="display:block;width:12px;height:12px;border-radius:50%;background:rgba(255,255,255,.55);border:1px solid #000;box-sizing:border-box;cursor:copy"></span>' }),
      draggable: true, title: w('ptInsertHere') })
        .on('click', () => handlers.current.onInsert?.(after, p))
        .on('dragend', e => { const q = e.target.getLatLng(); handlers.current.onInsert?.(after, { lat: q.lat, lng: q.lng }); })
        .addTo(group);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, outline, fields, selected, barriers, pending, access, !!onSelect, !!onMove, !!onInsert, !!onRemove, !!onPointSelect, activePoint]);

  const locate = async (): Promise<boolean> => {
    setIssue(false);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') { setIssue(true); return false; }
      const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      map.current?.setView([fix.coords.latitude, fix.coords.longitude], 17, { animate: true });
      return true;
    } catch { setIssue(true); return false; }
  };
  useEffect(() => {
    if (state !== 'ready' || !onReady) return;
    onReady({
      zoomIn: () => map.current?.zoomIn?.(), zoomOut: () => map.current?.zoomOut?.(), fit,
      locate: () => locate(),
      flyTo: (p, zoom = 17) => { const m = map.current; if (m?.flyTo) m.flyTo([p.lat, p.lng], zoom, { duration: 0.8 }); else m?.setView([p.lat, p.lng], zoom); },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, onReady]);

  // Position des Punkt-Menüs: Leaflet ist ein äusseres Objekt; «tick» rendert beim Verschieben der Karte neu.
  // eslint-disable-next-line react-hooks/refs
  const menuAt = activePoint !== null && outline[activePoint] && state === 'ready' ? map.current?.latLngToContainerPoint?.(ll(outline[activePoint])) ?? null : null;

  const mapBox = (
    <>
        <div ref={host} style={{ position: 'absolute', inset: 0, borderRadius: fill ? 0 : 18, overflow: 'hidden', background: '#0b1418', zIndex: 0, isolation: 'isolate' }} />
        {state !== 'ready' ? (
          <View style={s.overlay}>
            <Text style={s.text}>{w(state === 'failed' ? 'mapFailed' : 'mapLoading')}</Text>
            {state === 'failed' ? (
              <Pressable accessibilityRole="button" style={s.button} onPress={() => { setState('loading'); setAttempt(a => a + 1); }}>
                <Text style={s.text}>{w('retry')}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {fill && state === 'ready' ? overlay : null}
        {fill && menuAt && activePoint !== null ? (
          <View style={[s.menu, { left: menuAt.x + 14, top: menuAt.y + 10 }]} testID="ground-point-menu">
            <Text style={s.menuTitle}>{w('ptTitle', { n: activePoint + 1, m: outline.length })}</Text>
            <View style={s.menuRow}><Text style={s.menuText}>{w('ptMove')}</Text><Text style={s.menuKey}>{w('ptMoveHint')}</Text></View>
            {onInsert && activePoint < outline.length && outline.length >= 2 ? (
              <Pressable accessibilityRole="button" style={s.menuRow} testID="ground-point-insert"
                onPress={() => { const a = outline[activePoint], b = outline[(activePoint + 1) % outline.length]; onInsert(activePoint, { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 }); }}>
                <Text style={s.menuText}>{w('ptInsert')}</Text>
              </Pressable>
            ) : null}
            {onRemove ? (
              <Pressable accessibilityRole="button" style={s.menuRow} onPress={() => onRemove(activePoint)} testID="ground-point-delete">
                <Text style={[s.menuText, { color: '#FF6B6B' }]}>{w('ptDelete')}</Text><Text style={s.menuKey}>⌫</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
    </>
  );
  if (fill) return <View style={s.fill}>{mapBox}{issue ? <Text accessibilityRole="alert" style={s.issue}>{t('locationDenied')}</Text> : null}</View>;
  return (
    <View style={s.wrap}>
      <View style={[s.map, height ? { height } : null]}>
        {mapBox}
      </View>
      <Text style={s.legend}>
        <Text style={{ color: BARRIER_COLOR }}>━ </Text>{w('legendBarrier')}{'   '}
        <Text style={{ color: '#7AA2FF' }}>● </Text>{w('legendAccess')}{'   '}
        <Text style={{ color: C.warning }}>● </Text>{w('legendArticle')}{'   '}
        <Text style={{ color: '#00FFCC' }}>┅ </Text>{w('legendSketch')}
      </Text>
      <View style={s.controls}>
        <Pressable accessibilityRole="button" style={s.button} onPress={() => fit()}><Text style={s.text}>{t('fit')}</Text></Pressable>
        <Pressable accessibilityRole="button" style={s.button} onPress={() => { void locate(); }}><Text style={s.text}>{t('myLocation')}</Text></Pressable>
      </View>
      {issue ? <Text accessibilityRole="alert" style={s.text}>{t('locationDenied')}</Text> : null}
    </View>
  );
}
const s = StyleSheet.create({
  wrap: { gap: 8 }, map: { height: 420, borderRadius: 18, overflow: 'hidden' },
  fill: { flex: 1, position: 'relative', overflow: 'hidden' },
  issue: { position: 'absolute', bottom: 70, left: 16, color: C.white, backgroundColor: 'rgba(14,18,20,0.85)', padding: 10, borderRadius: 10 },
  menu: { position: 'absolute', width: 210, padding: 6, borderRadius: 14, backgroundColor: 'rgba(14,18,20,0.92)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', zIndex: 20 },
  menuTitle: { color: C.muted, fontSize: 11, letterSpacing: 0.6, paddingHorizontal: 10, paddingTop: 6, paddingBottom: 4 },
  menuRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, paddingHorizontal: 10, borderRadius: 8 },
  menuText: { color: C.white, fontSize: 13 }, menuKey: { color: C.muted, fontSize: 12 },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 16 },
  legend: { color: C.muted, fontSize: 13 },
  controls: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { minHeight: 48, padding: 12, borderRadius: 12, backgroundColor: C.cardAlt, justifyContent: 'center' }, text: { color: C.white },
});
