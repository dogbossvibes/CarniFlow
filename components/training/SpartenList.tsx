import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { DISCIPLINES, type Discipline } from '@/constants/disciplines';
import { DEFAULT_SPARTEN } from '@/constants/sparten';
import { sparteStil } from '@/constants/spartenStil';
import { SparteBadge } from '@/components/training/SparteBadge';
import { MANTRAIL_CATEGORY } from '@/features/mantrailing/model';
import { useProfile } from '@/hooks/useProfile';
import { useSession } from '@/hooks/useSession';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { AnyvoSwipeRow } from '@/components/ui/AnyvoSwipeRow';
import { AnyvoActionMenu, type AnyvoMenuAction } from '@/components/ui/AnyvoActionMenu';
import { useUndoToast } from '@/components/ui/UndoToast';
import {
  EMPTY_LAYOUT, hideKey, loadLayout, moveKey, saveLayout, showKey, visibleKeys, type SpartenLayout,
} from '@/lib/spartenLayout';
import { haptic, tapHaptic } from '@/lib/haptics';
import { useT } from '@/i18n';

// Sparten-Liste im Training-Tab (Entscheid Nutzerin 2026-12-02, Prototyp
// outputs/prototyp-training.html): flache farbige Zeilen, Griff ≡ zum
// Umsortieren, lange drücken = Schnellmenü, Wischen = Starten / Ausblenden.
//
// Datenwirkung: keine. Reihenfolge/Ausblenden sind eine lokale Anzeige-
// Einstellung (lib/spartenLayout). Ausblenden löscht nichts und ändert das
// Profil nicht; ausgeblendete Sparten lassen sich unter der Liste wieder
// einblenden.

export const ROW_H = 76;
const GAP = 8;
const STEP = ROW_H + GAP;

type Item = { key: string; disc: Discipline; name: string };
type DragHandlers = { start: (k: string) => void; move: (k: string, dy: number) => void; end: (k: string) => void };

/** Sichtbare Standard-Reihenfolge: Fährte immer, sonst nach Profil-Sparten, «Eigene» zuletzt. */
export function availableSparten(aktive: readonly string[]): Discipline[] {
  return DISCIPLINES.filter(d => {
    if (d.key === 'faehrte' || d.key === 'eigene') return true;
    if (d.key === 'mantrailing') return aktive.includes(MANTRAIL_CATEGORY);
    return aktive.includes(d.label);
  });
}

export function SpartenList({ onDragChange }: { onDragChange?: (dragging: boolean) => void }) {
  const router = useRouter();
  const { t } = useT();
  const { profile } = useProfile();
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const reduceMotion = useReduceMotion();
  const showUndo = useUndoToast();

  const items: Item[] = useMemo(() => {
    const aktive = profile?.aktive_sparten ?? DEFAULT_SPARTEN;
    return availableSparten(aktive).map(d => ({
      key: d.key,
      disc: d,
      name: d.key === 'eigene' ? t('training.spartenOwn') : d.label,
    }));
  }, [profile?.aktive_sparten, t]);
  const keys = useMemo(() => items.map(i => i.key), [items]);

  const [layout, setLayout] = useState<SpartenLayout>(EMPTY_LAYOUT);
  // Neuester Stand für Rückgängig/Festschreiben (laufen später als das Rendern).
  const layoutRef = useRef(layout);
  useEffect(() => { layoutRef.current = layout; }, [layout]);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    loadLayout(userId).then(l => { if (alive) setLayout(l); });
    return () => { alive = false; };
  }, [userId]);

  const update = useCallback((next: SpartenLayout, persist = true) => {
    setLayout(next);
    layoutRef.current = next;
    if (persist && userId) void saveLayout(userId, next);
  }, [userId]);

  const visible = useMemo(() => visibleKeys(keys, layout), [keys, layout]);
  const visibleRef = useRef(visible);
  useEffect(() => { visibleRef.current = visible; }, [visible]);
  const hidden = useMemo(() => layout.hidden.filter(k => keys.includes(k)), [keys, layout.hidden]);
  const byKey = useMemo(() => new Map(items.map(i => [i.key, i])), [items]);

  // ── Navigation ──────────────────────────────────────────────────────────
  const start = useCallback((it: Item) => {
    tapHaptic();
    if (it.key === 'eigene') { router.push('/unit/start'); return; }
    router.push({ pathname: '/unit/timer', params: { discipline: it.disc.label } });
  }, [router]);
  const open = useCallback((it: Item) => {
    tapHaptic();
    if (it.key === 'faehrte') { router.push('/track' as never); return; }
    if (it.key === 'mantrailing') { router.push('/mantrail' as never); return; }
    if (it.key === 'zughund') { router.push('/zughund' as never); return; }
    if (it.key === 'agility') { router.push('/agility' as never); return; }
    if (it.key === 'obedience' || it.key === 'mondioring') { router.push({ pathname: '/ring', params: { sport: it.key } } as never); return; }
    start(it);
  }, [router, start]);

  // ── Ausblenden mit Rückgängig (erst nach Frist gespeichert) ──────────────
  const hide = useCallback((it: Item) => {
    const before = layoutRef.current;
    update(hideKey(before, it.key), false);
    showUndo({
      message: t('training.spartenHiddenToast', { name: it.name }),
      onUndo: () => update(showKey(layoutRef.current, it.key), false),
      onCommit: () => { if (userId) void saveLayout(userId, layoutRef.current); },
    });
  }, [showUndo, t, update, userId]);

  const moveTo = useCallback((key: string, to: number) => {
    update(moveKey(keys, layoutRef.current, key, to));
  }, [keys, update]);

  // ── Schnellmenü ────────────────────────────────────────────────────────
  const [menuKey, setMenuKey] = useState<string | null>(null);
  const [hiddenMenu, setHiddenMenu] = useState(false);
  const menuItem = menuKey ? byKey.get(menuKey) : undefined;
  const menuActions: AnyvoMenuAction[] = menuItem ? [
    { key: 'open',   label: t('training.spartenOpen'),   icon: 'arrow-forward-circle-outline', onPress: () => open(menuItem) },
    { key: 'start',  label: t('training.spartenStart'),  icon: 'play-circle-outline', onPress: () => start(menuItem) },
    { key: 'top',    label: t('training.spartenTop'),    icon: 'arrow-up-outline', onPress: () => moveTo(menuItem.key, 0) },
    { key: 'bottom', label: t('training.spartenBottom'), icon: 'arrow-down-outline', onPress: () => moveTo(menuItem.key, visible.length - 1) },
    { key: 'hide',   label: t('training.spartenHide'),   icon: 'eye-off-outline', onPress: () => hide(menuItem) },
  ] : [];
  const hiddenActions: AnyvoMenuAction[] = hidden.map(k => ({
    key: `show-${k}`,
    label: t('training.spartenShowOne', { name: byKey.get(k)?.name ?? k }),
    icon: 'eye-outline',
    onPress: () => update(showKey(layoutRef.current, k)),
  }));

  // ── Ziehen am Griff ────────────────────────────────────────────────────
  const [offsets] = useState(() => new Map<string, Animated.Value>());
  const offset = useCallback((k: string) => {
    let v = offsets.get(k);
    if (!v) { v = new Animated.Value(0); offsets.set(k, v); }
    return v;
  }, [offsets]);
  const drag = useRef<{ key: string; from: number; to: number } | null>(null);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const resetPending = useRef(false);

  // Nach dem Umsortieren: Verschiebungen erst zurücksetzen, wenn die Zeilen
  // schon in neuer Reihenfolge stehen (vor dem Zeichnen) – kein Flackern.
  useLayoutEffect(() => {
    if (!resetPending.current) return;
    resetPending.current = false;
    offsets.forEach(v => v.setValue(0));
  }, [layout, offsets]);

  const shiftOthers = useCallback((key: string, from: number, to: number) => {
    visibleRef.current.forEach((k, j) => {
      if (k === key) return;
      let off = 0;
      if (from < to && j > from && j <= to) off = -STEP;
      if (from > to && j < from && j >= to) off = STEP;
      if (reduceMotion) offset(k).setValue(off);
      else Animated.timing(offset(k), { toValue: off, duration: 160, useNativeDriver: true }).start();
    });
  }, [offset, reduceMotion]);

  const dragStart = (k: string) => {
    const from = visibleRef.current.indexOf(k);
    if (from < 0) return;
    drag.current = { key: k, from, to: from };
    setDragKey(k);
    onDragChange?.(true);
    haptic.light();
  };
  const dragMove = (k: string, dy: number) => {
    const d = drag.current;
    if (!d || d.key !== k) return;
    const n = visibleRef.current.length;
    offset(k).setValue(Math.max(-d.from * STEP - 12, Math.min((n - 1 - d.from) * STEP + 12, dy)));
    const to = Math.max(0, Math.min(n - 1, d.from + Math.round(dy / STEP)));
    if (to !== d.to) { d.to = to; tapHaptic(); shiftOthers(k, d.from, to); }
  };
  const dragEnd = (k: string) => {
    const d = drag.current;
    drag.current = null;
    onDragChange?.(false);
    if (!d || d.key !== k) { setDragKey(null); return; }
    const finish = () => {
      resetPending.current = true;
      setDragKey(null);
      if (d.to !== d.from) moveTo(k, d.to);
      else offsets.forEach(v => v.setValue(0));
    };
    if (reduceMotion) finish();
    else Animated.timing(offset(k), { toValue: (d.to - d.from) * STEP, duration: 140, useNativeDriver: true }).start(finish);
  };
  // Die Griffe rufen immer die aktuellen Funktionen auf (PanResponder bleibt stabil).
  const dragHandlers = useRef<DragHandlers>({ start: () => {}, move: () => {}, end: () => {} });
  useEffect(() => { dragHandlers.current = { start: dragStart, move: dragMove, end: dragEnd }; });

  return (
    <View>
      <Text style={s.title} accessibilityRole="header">{t('training.spartenTitle')}</Text>
      <View style={{ height: visible.length * STEP }}>
        {visible.map((k, i) => {
          const it = byKey.get(k);
          if (!it) return null;
          return (
            <Animated.View
              key={k}
              style={[s.slot, { top: i * STEP, zIndex: dragKey === k ? 10 : 1, elevation: dragKey === k ? 8 : 0, transform: [{ translateY: offset(k) }] }]}
            >
              <SparteRow
                item={it}
                lifted={dragKey === k}
                onPress={() => open(it)}
                onLongPress={() => { haptic.light(); setMenuKey(k); }}
                onStart={() => start(it)}
                onHide={() => hide(it)}
                onMoveBy={delta => moveTo(k, i + delta)}
                handlers={dragHandlers}
              />
            </Animated.View>
          );
        })}
      </View>

      {hidden.length > 0 && (
        <TouchableOpacity style={s.hiddenBtn} onPress={() => setHiddenMenu(true)} accessibilityRole="button">
          <Ionicons name="eye-off-outline" size={16} color={C.muted} />
          <Text style={s.hiddenTxt}>{t('training.spartenHiddenCount', { count: hidden.length })}</Text>
        </TouchableOpacity>
      )}

      <AnyvoActionMenu visible={!!menuItem} onClose={() => setMenuKey(null)} title={menuItem?.name} actions={menuActions} />
      <AnyvoActionMenu visible={hiddenMenu && hiddenActions.length > 0} onClose={() => setHiddenMenu(false)} title={t('training.spartenHiddenTitle')} actions={hiddenActions} />
    </View>
  );
}

function SparteRow({ item, lifted, onPress, onLongPress, onStart, onHide, onMoveBy, handlers }: {
  item: Item;
  lifted: boolean;
  onPress: () => void;
  onLongPress: () => void;
  onStart: () => void;
  onHide: () => void;
  onMoveBy: (delta: number) => void;
  handlers: React.RefObject<DragHandlers>;
}) {
  const { t } = useT();
  const stil = sparteStil(item.key);
  const k = item.key;

  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onShouldBlockNativeResponder: () => true,
    onPanResponderGrant: () => handlers.current.start(k),
    onPanResponderMove: (_e, g) => handlers.current.move(k, g.dy),
    onPanResponderRelease: () => handlers.current.end(k),
    onPanResponderTerminate: () => handlers.current.end(k),
  }), [handlers, k]);

  return (
    <View style={[s.rowWrap, lifted && s.lifted]}>
      <AnyvoSwipeRow
        onPress={onPress}
        onLongPress={onLongPress}
        accessibilityLabel={`${item.name}. ${item.disc.subtitle}`}
        testID={`sparte-row-${k}`}
        leftActions={[{ key: 'start', label: t('training.spartenStartShort'), icon: 'play', onPress: onStart }]}
        rightActions={[{ key: 'hide', label: t('training.spartenHide'), icon: 'eye-off-outline', onPress: onHide }]}
      >
        <View style={s.row}>
          {/* Variante A (Nutzerin 2026-12-02): dunkle Karte wie die übrigen, Spartenfarbe nur im Streifen und Buchstaben. */}
          <View style={[s.stripe, { backgroundColor: stil.buchstabenFarbe }]} />
          <SparteBadge sparteKey={k} size={46} borderColor={`${stil.buchstabenFarbe}33`} />
          <View style={s.tx}>
            <Text style={s.name} numberOfLines={1}>{item.name}</Text>
            <Text style={s.sub} numberOfLines={1}>{item.disc.subtitle}</Text>
          </View>
          {/* Griff: eigener Responder (tiefstes Element gewinnt), Antippen der Zeile bleibt frei. */}
          <View
            {...pan.panHandlers}
            style={s.handle}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={t('training.spartenHandle', { name: item.name })}
            accessibilityActions={[{ name: 'increment', label: t('training.spartenMoveDown') }, { name: 'decrement', label: t('training.spartenMoveUp') }]}
            onAccessibilityAction={e => onMoveBy(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
            testID={`sparte-handle-${k}`}
          >
            <Ionicons name="reorder-three" size={24} color={C.muted} />
          </View>
        </View>
      </AnyvoSwipeRow>
    </View>
  );
}

const s = StyleSheet.create({
  title:   { fontSize: 13, color: C.muted, fontWeight: '800', letterSpacing: 1.4, textTransform: 'uppercase', marginTop: 8, marginBottom: 10, marginLeft: 2 },
  slot:    { position: 'absolute', left: 0, right: 0, height: ROW_H },
  rowWrap: { height: ROW_H, borderRadius: 20, overflow: 'hidden', backgroundColor: C.card },
  lifted:  { transform: [{ scale: 1.02 }], shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 16, shadowOffset: { width: 0, height: 10 } },
  row:     { height: ROW_H, flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingRight: 4, borderRadius: 20, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, overflow: 'hidden' },
  stripe:  { width: 4, alignSelf: 'stretch', marginRight: 6 },
  tx:      { flex: 1, minWidth: 0 },
  name:    { fontSize: 17, fontWeight: '700', color: C.white },
  sub:     { fontSize: 13, fontWeight: '500', color: C.muted, marginTop: 2 },
  handle:  { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  hiddenBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 10, paddingHorizontal: 4, minHeight: 44 },
  hiddenTxt: { fontSize: 14, color: C.muted, fontWeight: '700' },
});
