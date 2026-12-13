import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Gesture, GestureDetector, ScrollView as GHScrollView } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation, measure, runOnJS, scrollTo, useAnimatedRef, useAnimatedStyle, useFrameCallback,
  useScrollViewOffset, useSharedValue, withRepeat, withSequence, withTiming, type SharedValue,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import type { HomeWidgetId } from '@/stores/homeScreenConfig';

// ──────────────────────────────────────────────────────────────────────────
// Bearbeiten-Modus, Ansicht «Karten» (Wunsch Nutzerin 13.12.2026): die echten
// Startseiten-Karten mit Inhalt, leicht verkleinert und wackelnd (wie Apps auf
// dem iPhone). Halten und ziehen verschiebt, «–» blendet aus. Die Karten selbst
// reagieren in dieser Ansicht nicht auf Tippen. Am oberen und unteren Rand
// scrollt die Seite beim Ziehen mit. Für viele oder sehr hohe Karten gibt es
// weiterhin die kompakte «Liste».
// Barrierefreiheit: jede Karte ist EIN Element mit «nach oben», «nach unten»,
// «ausblenden»; der Inhalt ist für Bildschirmleser ausgeblendet.
// ──────────────────────────────────────────────────────────────────────────

const AnimatedScroll = Animated.createAnimatedComponent(GHScrollView);
const GAP = 14;          // Abstand zwischen den Karten
const EDGE = 80;         // Randzone für das automatische Scrollen
const SCROLL_STEP = 9;   // Pixel pro Bild beim automatischen Scrollen

type Props = {
  ids: HomeWidgetId[];
  renderCard: (id: HomeWidgetId) => ReactNode;
  label: (id: HomeWidgetId) => string;
  reduceMotion: boolean;
  bottomInset: number;
  header?: ReactNode;
  footer?: ReactNode;
  onMove: (id: HomeWidgetId, dir: -1 | 1) => void;
  onHide: (id: HomeWidgetId) => void;
  onDragStart: () => void;
  onDragEnd: (id: HomeWidgetId, to: number) => void;
};

export function HomeEditCards(p: Props) {
  const [dragging, setDragging] = useState(false);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const scrollY = useScrollViewOffset(scrollRef);

  // Gemessene Lage jeder Karte (oben, Höhe) in der Liste.
  const tops = useSharedValue<number[]>([]);
  const heights = useSharedValue<number[]>([]);
  const contentH = useSharedValue(0);
  // Zieh-Zustand
  const active = useSharedValue(-1);
  const hover = useSharedValue(-1);
  const translation = useSharedValue(0);
  const startScroll = useSharedValue(0);
  const fingerY = useSharedValue(0);
  const viewTop = useSharedValue(0);
  const viewH = useSharedValue(0);

  const count = p.ids.length;

  // Ziel-Platz aus der Mitte der gezogenen Karte berechnen.
  const updateHover = () => {
    'worklet';
    const a = active.get();
    if (a < 0) return;
    const t = tops.get();
    const h = heights.get();
    const offset = translation.get() + scrollY.get() - startScroll.get();
    const center = (t[a] ?? 0) + (h[a] ?? 0) / 2 + offset;
    let target = 0;
    for (let i = 0; i < count; i++) {
      if (i === a) continue;
      if ((t[i] ?? 0) + (h[i] ?? 0) / 2 < center) target++;
    }
    hover.set(target);
  };

  // Automatisch scrollen, solange der Finger am Rand steht.
  useFrameCallback(() => {
    if (active.get() < 0) return;
    const y = fingerY.get() - viewTop.get();
    let delta = 0;
    if (y < EDGE) delta = -SCROLL_STEP;
    else if (y > viewH.get() - EDGE) delta = SCROLL_STEP;
    if (delta === 0) return;
    const max = Math.max(0, contentH.get() - viewH.get());
    const next = Math.max(0, Math.min(max, scrollY.get() + delta));
    if (next === scrollY.get()) return;
    scrollTo(scrollRef, 0, next, false);
    updateHover();
  });

  const finish = (id: HomeWidgetId, to: number) => {
    setDragging(false);
    active.set(-1);
    hover.set(-1);
    translation.set(0);
    p.onDragEnd(id, to);
  };
  const begin = () => { setDragging(true); p.onDragStart(); };

  return (
    <AnimatedScroll
      ref={scrollRef}
      style={{ flex: 1 }}
      contentContainerStyle={[s.content, { paddingBottom: p.bottomInset + 24 }]}
      scrollEnabled={!dragging}
      showsVerticalScrollIndicator={false}
      onLayout={e => { viewH.set(e.nativeEvent.layout.height); }}
      onContentSizeChange={(_w, h) => { contentH.set(h); }}
    >
      {p.header}
      <View>
        {p.ids.map((id, i) => (
          <CardItem
            key={id}
            id={id}
            index={i}
            count={count}
            label={p.label(id)}
            reduceMotion={p.reduceMotion}
            active={active}
            hover={hover}
            translation={translation}
            startScroll={startScroll}
            scrollY={scrollY}
            fingerY={fingerY}
            viewTop={viewTop}
            heights={heights}
            tops={tops}
            scrollRef={scrollRef}
            updateHover={updateHover}
            onMove={dir => p.onMove(id, dir)}
            onHide={() => p.onHide(id)}
            onDragStart={begin}
            onDragEnd={to => finish(id, to)}
          >
            {p.renderCard(id)}
          </CardItem>
        ))}
      </View>
      {p.footer}
    </AnimatedScroll>
  );
}

type ItemProps = {
  id: HomeWidgetId;
  index: number;
  count: number;
  label: string;
  reduceMotion: boolean;
  active: SharedValue<number>;
  hover: SharedValue<number>;
  translation: SharedValue<number>;
  startScroll: SharedValue<number>;
  scrollY: SharedValue<number>;
  fingerY: SharedValue<number>;
  viewTop: SharedValue<number>;
  heights: SharedValue<number[]>;
  tops: SharedValue<number[]>;
  scrollRef: ReturnType<typeof useAnimatedRef<Animated.ScrollView>>;
  updateHover: () => void;
  onMove: (dir: -1 | 1) => void;
  onHide: () => void;
  onDragStart: () => void;
  onDragEnd: (to: number) => void;
  children: ReactNode;
};

function CardItem(p: ItemProps) {
  const { t } = useT();
  // onDragStart/onDragEnd einzeln herausnehmen: Die Gesten-Worklets dürfen nicht das ganze
  // Props-Objekt `p` einfangen, sonst wird es samt `children` (echte Karte mit ihren Daten)
  // bei jedem Rendern auf den UI-Thread kopiert.
  const { index, active, hover, translation, startScroll, scrollY, fingerY, viewTop, heights, tops, scrollRef, updateHover, onDragStart, onDragEnd } = p;
  const [empty, setEmpty] = useState(false);
  const wiggle = useSharedValue(0);

  // Leichtes Wackeln (abwechselnd links/rechts beginnend), aus bei «Bewegung reduzieren».
  useEffect(() => {
    if (p.reduceMotion) { wiggle.set(0); return; }
    const dir = index % 2 === 0 ? 1 : -1;
    wiggle.set(withRepeat(withSequence(
      withTiming(0.7 * dir, { duration: 140 }),
      withTiming(-0.7 * dir, { duration: 140 }),
    ), -1, true));
    return () => cancelAnimation(wiggle);
  }, [p.reduceMotion, index, wiggle]);

  const pan = Gesture.Pan()
    .activateAfterLongPress(250)
    .onStart(e => {
      const m = measure(scrollRef);
      if (m) viewTop.set(m.pageY);
      active.set(index);
      hover.set(index);
      translation.set(0);
      startScroll.set(scrollY.get());
      fingerY.set(e.absoluteY);
      runOnJS(onDragStart)();
    })
    .onUpdate(e => {
      translation.set(e.translationY);
      fingerY.set(e.absoluteY);
      updateHover();
    })
    .onFinalize((_e, success) => {
      if (active.get() !== index) return;
      runOnJS(onDragEnd)(success ? hover.get() : index);
    });

  const style = useAnimatedStyle(() => {
    const a = active.get();
    if (a === index) {
      const offset = translation.get() + scrollY.get() - startScroll.get();
      return { transform: [{ translateY: offset }, { scale: 0.97 }, { rotate: '-1.2deg' }], zIndex: 20, opacity: 1 };
    }
    let shift = 0;
    if (a >= 0) {
      const h = hover.get();
      const size = (heights.get()[a] ?? 0) + GAP;
      if (a < index && index <= h) shift = -size;
      else if (h <= index && index < a) shift = size;
    }
    return {
      transform: [{ translateY: a < 0 ? 0 : withTiming(shift, { duration: 160 }) }, { scale: 0.93 }, { rotate: `${wiggle.get()}deg` }],
      zIndex: 0,
      opacity: a >= 0 ? 0.6 : 1,
    };
  });

  const a11yActions = [
    ...(index > 0 ? [{ name: 'moveUp', label: t('home.moveUp', { label: p.label }) }] : []),
    ...(index < p.count - 1 ? [{ name: 'moveDown', label: t('home.moveDown', { label: p.label }) }] : []),
    { name: 'hide', label: t('home.hideCard', { label: p.label }) },
  ];

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        style={[s.item, style]}
        onLayout={e => {
          const { y, height } = e.nativeEvent.layout;
          tops.modify(arr => { 'worklet'; arr[index] = y; return arr; });
          heights.modify(arr => { 'worklet'; arr[index] = height; return arr; });
        }}
        accessible
        accessibilityLabel={p.label}
        accessibilityHint={t('home.dragHint')}
        accessibilityActions={a11yActions}
        onAccessibilityAction={e => {
          if (e.nativeEvent.actionName === 'moveUp') p.onMove(-1);
          else if (e.nativeEvent.actionName === 'moveDown') p.onMove(1);
          else if (e.nativeEvent.actionName === 'hide') p.onHide();
        }}
      >
        {/* Inhalt: sichtbar, aber ohne Tippen und für Bildschirmleser ausgeblendet. */}
        <View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          onLayout={e => setEmpty(e.nativeEvent.layout.height < 2)}
        >
          {p.children}
        </View>
        {empty && (
          <View style={s.placeholder} pointerEvents="none">
            <Text style={s.placeholderLabel}>{p.label}</Text>
            <Text style={s.placeholderHint}>{t('home.cardEmptyNow')}</Text>
          </View>
        )}
        <View style={s.grip} pointerEvents="none" />
        <TouchableOpacity style={s.minus} onPress={p.onHide} hitSlop={10}
          accessibilityLabel={t('home.hideCard', { label: p.label })}>
          <Ionicons name="remove" size={15} color={C.white} />
        </TouchableOpacity>
      </Animated.View>
    </GestureDetector>
  );
}

const s = StyleSheet.create({
  content: { paddingTop: 10 },
  item: { marginBottom: GAP, paddingTop: 4 },
  grip: { position: 'absolute', top: 0, alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.35)' },
  minus: {
    position: 'absolute', top: -10, left: 6, width: 26, height: 26, borderRadius: 13, zIndex: 5,
    backgroundColor: '#3A3A3A', borderWidth: 2, borderColor: C.bg, alignItems: 'center', justifyContent: 'center',
  },
  placeholder: {
    marginHorizontal: 20, borderWidth: 1, borderStyle: 'dashed', borderColor: C.borderLight, borderRadius: 16,
    paddingVertical: 14, paddingHorizontal: 16,
  },
  placeholderLabel: { color: C.white, fontSize: 15, fontWeight: '700' },
  placeholderHint: { color: C.textMuted, fontSize: 12, marginTop: 2 },
});
