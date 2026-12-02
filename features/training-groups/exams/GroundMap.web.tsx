import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { C } from '@/constants/colors';
import type { GeoPoint, GroundBarrier, GroundField } from '@/features/tracking-exchange/groups/groundService';
import { defaultTileSource, loadLeaflet, TILE_SOURCES, type Leaflet, type LeafletGroup, type LeafletMap } from '@/features/web/leaflet';
import { useWebT } from '@/features/web/webI18n';
import { useExamGroundT } from './groundI18n';

// Browser-Gegenstück zu GroundMap.tsx (gleiche Props). Leaflet mit swisstopo/basemap.de statt der nativen Karte.
const FIELD_COLORS = ['#00FFCC', '#FFB800', '#7AA2FF', '#FF7AC8', '#9BE15D', '#FF8A5B'];
export const fieldColor = (i: number) => FIELD_COLORS[i % FIELD_COLORS.length];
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
};

export function GroundMap(props: Props) {
  const { outline, fields, selected, onAdd, onMove, onSelect, barriers = [], pending = [], access = null, height } = props;
  const t = useExamGroundT(), w = useWebT();
  const host = useRef<HTMLDivElement>(null);
  const lib = useRef<Leaflet | null>(null), map = useRef<LeafletMap | null>(null), layer = useRef<LeafletGroup | null>(null);
  const handlers = useRef({ onAdd, onMove, onSelect });
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0), [issue, setIssue] = useState(false);
  const all = outline.length ? outline : fields.flatMap(f => f.polygon);
  const [initial] = useState(() => all[0]);

  useEffect(() => { handlers.current = { onAdd, onMove, onSelect }; }, [onAdd, onMove, onSelect]);

  const fit = () => {
    if (all.length) map.current?.fitBounds(all.map(ll), { padding: [40, 40], animate: true });
  };

  // Karte einmal anlegen; Zeichnen verschiebt die Kamera nicht.
  useEffect(() => {
    let alive = true;
    loadLeaflet().then(L => {
      if (!alive || !host.current) return;
      lib.current = L;
      const m = L.map(host.current, { zoomControl: true, attributionControl: true });
      const base = {
        [w('layerChImage')]: L.tileLayer(TILE_SOURCES.chImage.url, { ...TILE_SOURCES.chImage.options }),
        [w('layerChMap')]: L.tileLayer(TILE_SOURCES.chMap.url, { ...TILE_SOURCES.chMap.options }),
        [w('layerDeMap')]: L.tileLayer(TILE_SOURCES.deMap.url, { ...TILE_SOURCES.deMap.options }),
      };
      const first = defaultTileSource(initial);
      base[w(first === 'chImage' ? 'layerChImage' : 'layerDeMap')].addTo(m);
      L.control.layers(base, undefined, { collapsed: true }).addTo(m);
      layer.current = L.layerGroup().addTo(m) as LeafletGroup;
      m.setView([initial?.lat ?? 47.3769, initial?.lng ?? 8.5417], 17);
      m.on('click', e => handlers.current.onAdd?.({ lat: e.latlng.lat, lng: e.latlng.lng }));
      map.current = m;
      setState('ready');
    }).catch(() => { if (alive) setState('failed'); });
    return () => { alive = false; map.current?.remove(); map.current = null; layer.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  const fitted = useRef(false);
  useEffect(() => {
    if (state === 'ready' && !fitted.current && all.length) { fitted.current = true; fit(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, all.length > 0]);

  // Inhalte bei jeder Änderung neu zeichnen.
  useEffect(() => {
    const L = lib.current, group = layer.current;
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
      L.marker(ll(p), { icon: dot(L, '#FFFFFF', 16), draggable: true, autoPan: true })
        .on('dragend', e => { const q = e.target.getLatLng(); handlers.current.onMove?.(i, { lat: q.lat, lng: q.lng }); })
        .addTo(group);
    });
  }, [state, outline, fields, selected, barriers, pending, access, onSelect, onMove, t]);

  const locate = async () => {
    setIssue(false);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') { setIssue(true); return; }
      const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      map.current?.setView([fix.coords.latitude, fix.coords.longitude], 17, { animate: true });
    } catch { setIssue(true); }
  };

  return (
    <View style={s.wrap}>
      <View style={[s.map, height ? { height } : null]}>
        <div ref={host} style={{ position: 'absolute', inset: 0, borderRadius: 18, overflow: 'hidden', background: '#0b1418' }} />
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
      </View>
      <Text style={s.legend}>
        <Text style={{ color: BARRIER_COLOR }}>━ </Text>{w('legendBarrier')}{'   '}
        <Text style={{ color: '#7AA2FF' }}>● </Text>{w('legendAccess')}{'   '}
        <Text style={{ color: C.warning }}>● </Text>{w('legendArticle')}{'   '}
        <Text style={{ color: '#00FFCC' }}>┅ </Text>{w('legendSketch')}
      </Text>
      <View style={s.controls}>
        <Pressable accessibilityRole="button" style={s.button} onPress={fit}><Text style={s.text}>{t('fit')}</Text></Pressable>
        <Pressable accessibilityRole="button" style={s.button} onPress={() => { void locate(); }}><Text style={s.text}>{t('myLocation')}</Text></Pressable>
      </View>
      {issue ? <Text accessibilityRole="alert" style={s.text}>{t('locationDenied')}</Text> : null}
    </View>
  );
}
const s = StyleSheet.create({
  wrap: { gap: 8 }, map: { height: 420, borderRadius: 18, overflow: 'hidden' },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 16 },
  legend: { color: C.muted, fontSize: 13 },
  controls: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { minHeight: 48, padding: 12, borderRadius: 12, backgroundColor: C.cardAlt, justifyContent: 'center' }, text: { color: C.white },
});
