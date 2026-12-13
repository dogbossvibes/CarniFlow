import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { HomeEditCards } from '@/components/home/HomeEditCards';
import { BackHandler, Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Gesture, GestureDetector, ScrollView } from 'react-native-gesture-handler';
import Animated, {
  runOnJS, useAnimatedStyle, useSharedValue, withTiming, type SharedValue,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { haptic } from '@/lib/haptics';
import { useT, type TranslationKey } from '@/i18n';
import { useUndoToast } from '@/components/ui/UndoToast';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import {
  HOME_WIDGETS_META, moveVisibleWidget, moveVisibleWidgetTo, resetHomeScreenConfigDeferred,
  restoreWidgetAtEnd, setHomeScreenConfig, setWidgetVisible, visibleWidgets,
  type HomeScreenConfig, type HomeWidgetId,
} from '@/stores/homeScreenConfig';

// ──────────────────────────────────────────────────────────────────────────
// Bearbeiten-Modus der Startseite (Variante A, Entscheid Nutzerin 12.12.2026):
// Lange drücken auf eine Karte → alle Karten als Kacheln mit Griff. Halten und
// ziehen verschiebt, ▲▼ verschieben ohne Ziehen, «–» blendet aus (mit
// Rückgängig), «+ Karte hinzufügen» holt Ausgeblendete zurück. Gespeichert
// wird über den bestehenden Store (pro Konto, auf diesem Gerät). Nur
// Darstellung: Es werden keine Daten gelöscht.
// Barrierefreiheit: jede Kachel ist EIN Element mit den Aktionen «nach oben»,
// «nach unten», «ausblenden» (VoiceOver, TalkBack, Schalter-/Augensteuerung).
// Android: Die Zurück-Taste beendet zuerst den Bearbeiten-Modus.
// ──────────────────────────────────────────────────────────────────────────

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export const WIDGET_LABEL_KEY: Record<HomeWidgetId, TranslationKey> = {
  gassi: 'home.widgetGassi',
  heat: 'home.widgetHeat',
  caring: 'home.widgetCaring',
  due: 'homeDue.title',
  connect: 'home.widgetConnect',
  club: 'home.widgetClub',
  trainings: 'home.widgetTrainings',
  week: 'home.widgetWeek',
  track_weather: 'home.widgetTrackWeather',
  smart_analysis: 'home.widgetSmartAnalysis',
  quick_actions: 'home.widgetQuickActions',
  recent_sessions: 'home.widgetRecentSessions',
  badges: 'home.widgetBadges',
  dogs: 'home.widgetDogs',
  dog_backpack: 'home.widgetDogBackpack',
};

export const WIDGET_DESC_KEY: Record<HomeWidgetId, TranslationKey> = {
  gassi: 'home.widgetGassiDesc',
  heat: 'home.widgetHeatDesc',
  caring: 'home.widgetCaringDesc',
  due: 'homeDue.widgetDesc',
  connect: 'home.widgetConnectDesc',
  club: 'home.widgetClubDesc',
  trainings: 'home.widgetTrainingsDesc',
  week: 'home.widgetWeekDesc',
  track_weather: 'home.widgetTrackWeatherDesc',
  smart_analysis: 'home.widgetSmartAnalysisDesc',
  quick_actions: 'home.widgetQuickActionsDesc',
  recent_sessions: 'home.widgetRecentSessionsDesc',
  badges: 'home.widgetBadgesDesc',
  dogs: 'home.widgetDogsDesc',
  dog_backpack: 'home.widgetDogBackpackDesc',
};

const DEFAULT_STEP = 78; // Kachelhöhe + Abstand, wird nach dem ersten Layout gemessen

type Props = {
  config: HomeScreenConfig;
  onDone: () => void;
  bottomInset?: number;
  /** Rendert die echte Karte (Ansicht «Karten»). Fehlt er, gibt es nur die Liste. */
  renderCard?: (id: HomeWidgetId) => ReactNode;
};

type EditView = 'cards' | 'list';
// Zuletzt gewählte Ansicht, solange die App läuft (Standard: echte Karten).
let lastView: EditView = 'cards';
const rememberView = (next: EditView) => { lastView = next; };

export function HomeEditMode({ config, onDone, bottomInset = 0, renderCard }: Props) {
  const { t } = useT();
  const showUndo = useUndoToast();
  const [addOpen, setAddOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [view, setViewState] = useState<EditView>(renderCard ? lastView : 'list');
  const setView = (next: EditView) => { rememberView(next); setViewState(next); haptic.selection(); };
  const reduceMotion = useReduceMotion();
  // Aktueller Stand für Rückrufe, die später laufen (Rückgängig, Ziehen-Ende).
  const currentConfigRef = useRef(config);
  useEffect(() => { currentConfigRef.current = config; }, [config]);

  const visible = visibleWidgets(config);
  const hidden = config.widgetOrder.filter(w => config.hiddenWidgets.includes(w));

  // Gemeinsamer Zieh-Zustand (UI-Thread): welche Kachel, wo sie gestartet ist,
  // wohin sie gerade zeigt und wie weit der Finger gezogen hat.
  const activeIndex = useSharedValue(-1);
  const hoverIndex = useSharedValue(-1);
  const dragY = useSharedValue(0);
  const step = useSharedValue(DEFAULT_STEP);

  // Android-Zurück: Bearbeiten beenden statt Tab/App verlassen.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onDone(); return true; });
    return () => sub.remove();
  }, [onDone]);

  const label = useCallback((id: HomeWidgetId) => t(WIDGET_LABEL_KEY[id]), [t]);

  const move = (id: HomeWidgetId, dir: -1 | 1) => {
    haptic.selection();
    setHomeScreenConfig(moveVisibleWidget(config, id, dir));
  };

  const hide = (id: HomeWidgetId) => {
    haptic.light();
    setHomeScreenConfig(setWidgetVisible(config, id, false));
    showUndo({
      message: t('home.cardHidden', { label: label(id) }),
      // Rückgängig zeigt die Karte wieder an ihrem alten Platz (ausgeblendete
      // Karten behalten ihren Platz in der Reihenfolge).
      onUndo: () => setHomeScreenConfig(setWidgetVisible(currentConfigRef.current, id, true)),
    });
  };

  const restore = (id: HomeWidgetId) => {
    haptic.light();
    setHomeScreenConfig(restoreWidgetAtEnd(config, id));
  };

  const onReset = () => {
    const reset = resetHomeScreenConfigDeferred();
    showUndo({ message: t('undo.homeReset'), onCommit: reset.commit, onUndo: reset.undo });
  };

  // Ziehen beendet: neue Reihenfolge speichern, danach Verschiebungen zurücksetzen.
  const commitDrag = (id: HomeWidgetId, to: number) => {
    setDragging(false);
    // Verschiebungen sofort und ohne Animation zurücksetzen, dann die neue
    // Reihenfolge rendern (sonst «springen» die Nachbarn sichtbar zurück).
    activeIndex.set(-1);
    hoverIndex.set(-1);
    dragY.set(0);
    setHomeScreenConfig(moveVisibleWidgetTo(currentConfigRef.current, id, to));
  };
  const startDrag = () => { setDragging(true); haptic.medium(); };

  const addButton = (
    <TouchableOpacity
      style={s.addBtn}
      onPress={() => setAddOpen(true)}
      accessibilityRole="button"
      accessibilityLabel={t('home.addCard')}
      accessibilityHint={t('home.addCardHint')}
    >
      <Ionicons name="add" size={18} color={C.accent} />
      <Text style={s.addText}>{t('home.addCard')}</Text>
      {hidden.length > 0 && <View style={s.badge}><Text style={s.badgeText}>{hidden.length}</Text></View>}
    </TouchableOpacity>
  );


  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <View style={s.bar}>
        <TouchableOpacity onPress={onReset} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('home.reset')}>
          <Text style={s.ghost}>{t('home.editDefault')}</Text>
        </TouchableOpacity>
        <Text style={s.title} numberOfLines={1} accessibilityRole="header">{t('home.editTitle')}</Text>
        <TouchableOpacity onPress={onDone} style={s.done} accessibilityRole="button" accessibilityLabel={t('home.editDone')}>
          <Text style={s.doneText}>{t('home.editDone')}</Text>
        </TouchableOpacity>
      </View>
      {renderCard && (
        <View style={s.seg} accessibilityRole="tablist">
          {(['cards', 'list'] as const).map(v => (
            <TouchableOpacity key={v} style={[s.segBtn, view === v && s.segBtnOn]} onPress={() => setView(v)}
              accessibilityRole="tab" accessibilityState={{ selected: view === v }}>
              <Text style={[s.segText, view === v && s.segTextOn]}>{t(v === 'cards' ? 'home.editViewCards' : 'home.editViewList')}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
      {view === 'cards' && renderCard ? (
        <HomeEditCards
          ids={visible}
          renderCard={renderCard}
          label={label}
          reduceMotion={reduceMotion}
          bottomInset={bottomInset}
          header={<Text style={[s.hint, s.hintCards]}>{t('home.editHintCards')}</Text>}
          footer={<View style={s.cardsFooter}>{addButton}</View>}
          onMove={move}
          onHide={hide}
          onDragStart={() => haptic.medium()}
          onDragEnd={(id, to) => setHomeScreenConfig(moveVisibleWidgetTo(currentConfigRef.current, id, to))}
        />
      ) : (
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[s.content, { paddingBottom: bottomInset + 24 }]}
        scrollEnabled={!dragging}
        showsVerticalScrollIndicator={false}
      >
        <Text style={s.hint}>{t('home.editHint')}</Text>
        {visible.map((id, i) => (
          <EditTile
            key={id}
            index={i}
            count={visible.length}
            label={label(id)}
            description={t(WIDGET_DESC_KEY[id])}
            icon={HOME_WIDGETS_META[id].icon as IconName}
            activeIndex={activeIndex}
            hoverIndex={hoverIndex}
            dragY={dragY}
            step={step}
            reduceMotion={reduceMotion}
            onMove={dir => move(id, dir)}
            onHide={() => hide(id)}
            onDragStart={startDrag}
            onDragEnd={to => commitDrag(id, to)}
          />
        ))}
        {addButton}
      </ScrollView>
      )}

      <Modal visible={addOpen} transparent animationType="slide" onRequestClose={() => setAddOpen(false)}>
        <Pressable style={s.backdrop} onPress={() => setAddOpen(false)} accessibilityRole="button" accessibilityLabel={t('common.close')} />
        <View style={[s.sheet, { paddingBottom: bottomInset + 20 }]}>
          <View style={s.handle} />
          <Text style={s.sheetTitle} accessibilityRole="header">{t('home.addCard')}</Text>
          <Text style={s.sheetHint}>{hidden.length ? t('home.addCardHint') : t('home.addCardEmpty')}</Text>
          {hidden.map((id, i) => (
            <TouchableOpacity
              key={id}
              style={[s.addRow, i < hidden.length - 1 && s.addRowLine]}
              onPress={() => { restore(id); if (hidden.length <= 1) setAddOpen(false); }}
              accessibilityRole="button"
              accessibilityLabel={t('home.addCardItem', { label: label(id) })}
              accessibilityHint={t(WIDGET_DESC_KEY[id])}
            >
              <Ionicons name={HOME_WIDGETS_META[id].icon as IconName} size={18} color={C.muted} />
              <View style={{ flex: 1 }}>
                <Text style={s.rowLabel}>{label(id)}</Text>
                <Text style={s.rowDesc} numberOfLines={2}>{t(WIDGET_DESC_KEY[id])}</Text>
              </View>
              <View style={s.plus}><Ionicons name="add" size={18} color={C.accentText} /></View>
            </TouchableOpacity>
          ))}
          <TouchableOpacity style={s.sheetClose} onPress={() => setAddOpen(false)} accessibilityRole="button">
            <Text style={s.ghost}>{t('common.close')}</Text>
          </TouchableOpacity>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

type TileProps = {
  index: number;
  count: number;
  label: string;
  description: string;
  icon: IconName;
  activeIndex: SharedValue<number>;
  hoverIndex: SharedValue<number>;
  dragY: SharedValue<number>;
  step: SharedValue<number>;
  reduceMotion: boolean;
  onMove: (dir: -1 | 1) => void;
  onHide: () => void;
  onDragStart: () => void;
  onDragEnd: (to: number) => void;
};

function EditTile(p: TileProps) {
  const { t } = useT();
  const { index, count } = p;
  const { activeIndex, hoverIndex, dragY, step } = p;
  const duration = p.reduceMotion ? 0 : 160;

  // Halten (0,3 s), dann ziehen. Vorher scrollt die Liste ganz normal.
  const pan = Gesture.Pan()
    .activateAfterLongPress(300)
    .onStart(() => {
      activeIndex.set(index);
      hoverIndex.set(index);
      dragY.set(0);
      runOnJS(p.onDragStart)();
    })
    .onUpdate(e => {
      dragY.set(e.translationY);
      const target = Math.round(index + e.translationY / step.get());
      hoverIndex.set(Math.max(0, Math.min(count - 1, target)));
    })
    .onFinalize((_e, success) => {
      if (activeIndex.get() !== index) return;
      runOnJS(p.onDragEnd)(success ? hoverIndex.get() : index);
    });

  const style = useAnimatedStyle(() => {
    const a = activeIndex.get();
    if (a === index) {
      return { transform: [{ translateY: dragY.get() }, { scale: 1.03 }], zIndex: 10, borderColor: C.accent };
    }
    if (a < 0) return { transform: [{ translateY: 0 }, { scale: 1 }], zIndex: 0, borderColor: C.border };
    let shift = 0;
    const h = hoverIndex.get();
    {
      if (a < index && index <= h) shift = -step.get();
      else if (h <= index && index < a) shift = step.get();
    }
    return { transform: [{ translateY: withTiming(shift, { duration }) }, { scale: 1 }], zIndex: 0, borderColor: C.border };
  });

  const a11yActions = [
    ...(index > 0 ? [{ name: 'moveUp', label: t('home.moveUp', { label: p.label }) }] : []),
    ...(index < count - 1 ? [{ name: 'moveDown', label: t('home.moveDown', { label: p.label }) }] : []),
    { name: 'hide', label: t('home.hideCard', { label: p.label }) },
  ];

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        style={[s.tile, style]}
        onLayout={index === 0 ? e => { step.set(e.nativeEvent.layout.height + TILE_GAP); } : undefined}
        accessible
        accessibilityLabel={`${p.label}. ${p.description}`}
        accessibilityHint={t('home.dragHint')}
        accessibilityActions={a11yActions}
        onAccessibilityAction={e => {
          if (e.nativeEvent.actionName === 'moveUp') p.onMove(-1);
          else if (e.nativeEvent.actionName === 'moveDown') p.onMove(1);
          else if (e.nativeEvent.actionName === 'hide') p.onHide();
        }}
      >
        <TouchableOpacity style={s.minus} onPress={p.onHide} hitSlop={8} accessibilityLabel={t('home.hideCard', { label: p.label })}>
          <Ionicons name="remove" size={14} color={C.white} />
        </TouchableOpacity>
        <Ionicons name="reorder-three" size={22} color={C.muted} style={{ marginLeft: 6 }} />
        <Ionicons name={p.icon} size={18} color={C.accent} />
        <View style={{ flex: 1 }}>
          <Text style={s.tileLabel} numberOfLines={1}>{p.label}</Text>
          <Text style={s.tileDesc} numberOfLines={1}>{p.description}</Text>
        </View>
        <TouchableOpacity style={[s.arrow, index === 0 && s.arrowOff]} disabled={index === 0} onPress={() => p.onMove(-1)} hitSlop={4}
          accessibilityLabel={t('home.moveUp', { label: p.label })}>
          <Ionicons name="chevron-up" size={16} color={index === 0 ? C.subtle : C.white} />
        </TouchableOpacity>
        <TouchableOpacity style={[s.arrow, index === count - 1 && s.arrowOff]} disabled={index === count - 1} onPress={() => p.onMove(1)} hitSlop={4}
          accessibilityLabel={t('home.moveDown', { label: p.label })}>
          <Ionicons name="chevron-down" size={16} color={index === count - 1 ? C.subtle : C.white} />
        </TouchableOpacity>
      </Animated.View>
    </GestureDetector>
  );
}

const TILE_GAP = 10;

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12 },
  title: { flex: 1, textAlign: 'center', color: C.white, fontSize: 16, fontWeight: '800' },
  ghost: { color: C.accent, fontSize: 14, fontWeight: '700' },
  done: { backgroundColor: C.accent, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 8, minHeight: 36, justifyContent: 'center' },
  doneText: { color: C.accentText, fontWeight: '800', fontSize: 14 },
  content: { paddingHorizontal: 20, paddingTop: 4 },
  hint: { color: C.textMuted, fontSize: 13, lineHeight: 18, marginBottom: 14 },
  hintCards: { paddingHorizontal: 20 },
  cardsFooter: { paddingHorizontal: 20 },
  seg: { flexDirection: 'row', marginHorizontal: 20, marginBottom: 8, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 12, padding: 3 },
  segBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 7, minHeight: 34, borderRadius: 9 },
  segBtnOn: { backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.borderLight },
  segText: { color: C.textMuted, fontSize: 13, fontWeight: '700' },
  segTextOn: { color: C.white },
  tile: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 64, marginBottom: TILE_GAP,
    backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 16, paddingVertical: 10, paddingRight: 10, paddingLeft: 6,
  },
  minus: {
    position: 'absolute', top: -7, left: -7, width: 22, height: 22, borderRadius: 11, zIndex: 2,
    backgroundColor: '#3A3A3A', borderWidth: 2, borderColor: C.bg, alignItems: 'center', justifyContent: 'center',
  },
  tileLabel: { color: C.white, fontSize: 15, fontWeight: '700' },
  tileDesc: { color: C.textMuted, fontSize: 12, marginTop: 2 },
  arrow: { width: 32, height: 32, borderRadius: 10, backgroundColor: C.cardAlt, alignItems: 'center', justifyContent: 'center' },
  arrowOff: { opacity: 0.5 },
  addBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 4,
    borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.borderLight, borderRadius: 16, paddingVertical: 14,
  },
  addText: { color: C.accent, fontSize: 15, fontWeight: '700' },
  badge: { backgroundColor: C.accentDim, borderRadius: 9, paddingHorizontal: 7, paddingVertical: 1 },
  badgeText: { color: C.accent, fontSize: 12, fontWeight: '800' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { backgroundColor: '#141414', borderTopLeftRadius: 22, borderTopRightRadius: 22, borderTopWidth: 1, borderColor: C.borderLight, paddingHorizontal: 20, paddingTop: 10 },
  handle: { alignSelf: 'center', width: 38, height: 5, borderRadius: 3, backgroundColor: '#3A3A3A', marginBottom: 12 },
  sheetTitle: { color: C.white, fontSize: 18, fontWeight: '800' },
  sheetHint: { color: C.textMuted, fontSize: 13, marginTop: 2, marginBottom: 10 },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, minHeight: 56 },
  addRowLine: { borderBottomWidth: 1, borderBottomColor: C.border },
  rowLabel: { color: C.white, fontSize: 15, fontWeight: '600' },
  rowDesc: { color: C.textMuted, fontSize: 12, marginTop: 2 },
  plus: { width: 28, height: 28, borderRadius: 14, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  sheetClose: { alignSelf: 'center', paddingVertical: 14 },
});
