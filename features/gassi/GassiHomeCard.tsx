import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import type { AppLocale } from '@/i18n/config';
import { formatDate } from '@/i18n/format';
import { useSession } from '@/hooks/useSession';
import type { Dog } from '@/types';
import { hapticTap } from '@/features/tracking/utils/haptics';
import { useGassiT, type GassiT } from './i18n';
import { formatAmount, formatClock, formatTarget, MAX_DOGS_PER_WALK, resolveGoal, weekProgress, weekStartMs } from './model';
import { getActiveWalk, loadStoredWalk, pausedMsAt, subscribeActiveWalk } from './recorder';
import { getLastDogs, pickStartDogs, setLastDogs } from './settings';
import { useGassiWeek } from './useGassiWeek';
import { routeLengthM, type RoutePlan } from '@/features/route-plans/model';
import { getGassiPlanChoice, listRoutePlans, setGassiPlanChoice, takePickedRoutePlan } from '@/features/route-plans/storage';
import { RoutePlanPicker } from '@/features/route-plans/RoutePlanPicker';
import { useRoutePlansT } from '@/features/route-plans/i18n';
import { formatKm } from '@/features/zughund/ui';

// Startseiten-Karte «Gassi»: ein Tipp startet den Spaziergang mit den zuletzt gewählten
// Hunden. Ringe zeigen das Wochenziel je Hund (Tipp öffnet das Ziel). Nur lesend; der
// Start selbst passiert im Spaziergang-Bildschirm (dort auch die Sperre gegen zwei Aufnahmen).

const RING_COLORS = [C.accent, '#7cc7ff', '#f5c542', '#c9a6ff'] as const;

export function weekRangeLabel(nowMs: number, locale: AppLocale): string {
  const start = new Date(weekStartMs(nowMs));
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  const withMonth: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
  // «7.–13. Dez.» bzw. «30. Nov. – 6. Dez.», wenn die Woche über einen Monatswechsel geht.
  if (start.getMonth() === end.getMonth()) return `${formatDate(start, { day: 'numeric' }, locale)}–${formatDate(end, withMonth, locale)}`;
  return `${formatDate(start, withMonth, locale)} – ${formatDate(end, withMonth, locale)}`;
}

function Ring({ ratio, color, size = 58 }: { ratio: number; color: string; size?: number }) {
  const stroke = 6;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const c = size / 2;
  const shown = Math.max(0, Math.min(1, ratio));
  return (
    <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
      <Circle cx={c} cy={c} r={r} stroke="rgba(255,255,255,0.09)" strokeWidth={stroke} fill="none" />
      {shown > 0 && (
        <Circle cx={c} cy={c} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={`${circ} ${circ}`} strokeDashoffset={circ * (1 - shown)} transform={`rotate(-90 ${c} ${c})`} />
      )}
    </Svg>
  );
}

/** Auswahl der Hunde (bis 4). Reine Darstellung, die Wahl gibt der Aufrufer weiter. */
export function GassiDogPicker({ visible, dogs, initial, t, onClose, onGo }: {
  visible: boolean; dogs: readonly Dog[]; initial: readonly string[]; t: GassiT;
  onClose: () => void; onGo: (ids: string[]) => void;
}) {
  // Startwert bei jedem Öffnen: der Aufrufer setzt einen neuen key, dann beginnt die Auswahl frisch.
  const [sel, setSel] = useState<string[]>(() => [...initial]);
  const atMax = sel.length >= MAX_DOGS_PER_WALK;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel={t('cancel')} />
      <View style={s.sheet}>
        <Text style={s.sheetTitle} accessibilityRole="header">{t('pickTitle')}</Text>
        <Text style={s.muted}>{t('pickHint')}</Text>
        <ScrollView style={{ maxHeight: 340, marginTop: 10 }}>
          {dogs.map(d => {
            const on = sel.includes(d.id);
            const disabled = !on && atMax;
            return (
              <TouchableOpacity key={d.id} style={[s.pickRow, disabled && { opacity: 0.45 }]} disabled={disabled}
                accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled }}
                onPress={() => { hapticTap(); setSel(v => (on ? v.filter(x => x !== d.id) : [...v, d.id])); }}>
                <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={on ? C.accent : C.textMuted} />
                <Text style={s.pickName}>{d.name}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
        {atMax && <Text style={[s.muted, { marginTop: 6 }]}>{t('pickMax')}</Text>}
        <TouchableOpacity style={[s.startBtn, { marginTop: 14 }, !sel.length && { opacity: 0.5 }]} disabled={!sel.length}
          accessibilityRole="button" onPress={() => onGo(sel)} testID="gassi-pick-go">
          <Text style={s.startText}>{`🐾  ${t('pickGo')}`}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.cancelBtn} onPress={onClose} accessibilityRole="button">
          <Text style={s.cancelText}>{t('cancel')}</Text>
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

// style: Aussenabstand vom Aufrufer. Auf der Startseite bringt jede Karte ihre
// 20 pt Seitenabstand selbst mit (siehe home.tsx), in der Gassi-Übersicht nicht.
export function GassiHomeCard({ dogs, showOverviewLink = true, style }: { dogs: readonly Dog[]; showOverviewLink?: boolean; style?: StyleProp<ViewStyle> }) {
  const t = useGassiT();
  const { locale } = useT();
  const router = useRouter();
  const { session } = useSession();
  const uid = session?.user?.id ?? null;
  const comma = locale !== 'en';
  const week = useGassiWeek(uid);
  const active = useSyncExternalStore(subscribeActiveWalk, getActiveWalk, getActiveWalk);
  const [storedActive, setStoredActive] = useState(false);
  const [saved, setSaved] = useState<string[]>([]);
  const [picker, setPicker] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  // Freiwillig geplante Strecke (zuletzt gewählte bleibt gewählt; Standard: ohne).
  const tp = useRoutePlansT();
  const [routePlans, setRoutePlans] = useState<RoutePlan[]>([]);
  const [planChoice, setPlanChoice] = useState<string | null>(null);
  const [planPicker, setPlanPicker] = useState(false);

  // Beim Öffnen: zuletzt gewählte Hunde und ob noch ein unterbrochener Spaziergang wartet.
  useFocusEffect(useCallback(() => {
    if (!uid) return;
    let alive = true;
    void getLastDogs(uid).then(v => { if (alive) setSaved(v); });
    void loadStoredWalk().then(w => { if (alive) setStoredActive(!!w && w.userId === uid); }).catch(() => {});
    const picked = takePickedRoutePlan('gassi');
    void (async () => {
      if (picked) await setGassiPlanChoice(uid, picked);
      const [list, choice] = await Promise.all([listRoutePlans(uid), getGassiPlanChoice(uid)]);
      if (alive) { setRoutePlans(list); setPlanChoice(choice); }
    })();
    setNow(Date.now());
    return () => { alive = false; };
  }, [uid]));

  const running = (active && active.userId === uid) ? active : null;
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);

  const dogIds = useMemo(() => dogs.map(d => d.id), [dogs]);
  const startDogs = useMemo(() => pickStartDogs(saved, dogIds), [saved, dogIds]);
  const dogName = useCallback((id: string) => dogs.find(d => d.id === id)?.name ?? '—', [dogs]);
  const plan = useMemo(() => routePlans.find(p => p.id === planChoice) ?? null, [routePlans, planChoice]);
  const choosePlan = useCallback((id: string | null) => {
    setPlanChoice(id);
    setPlanPicker(false);
    if (uid) void setGassiPlanChoice(uid, id);
  }, [uid]);

  const go = useCallback((ids: string[]) => {
    if (!ids.length) return;
    hapticTap();
    setPicker(false);
    setSaved(ids);
    if (uid) void setLastDogs(uid, ids);
    router.push(`/gassi/run?start=1&dogs=${ids.map(encodeURIComponent).join(',')}${plan ? `&plan=${encodeURIComponent(plan.id)}` : ''}` as never);
  }, [router, uid, plan]);

  if (!uid) return null;

  if (!dogs.length) {
    return (
      <View style={[s.card, style]}>
        <Text style={s.title}>{t('cardTitle')}</Text>
        <Text style={[s.muted, { marginTop: 6 }]}>{t('noDogs')}</Text>
        <TouchableOpacity style={[s.startBtn, { marginTop: 12 }]} onPress={() => router.push('/add-dog' as never)} accessibilityRole="button">
          <Text style={s.startText}>{t('addDog')}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const ringDogs = (running ? running.dogIds : startDogs).slice(0, MAX_DOGS_PER_WALK);
  return (
    <View style={[s.card, style]} testID="gassi-home-card">
      <View style={s.head}>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>{t('cardTitle')}</Text>
          <Text style={s.muted}>{weekRangeLabel(now, locale)}</Text>
        </View>
        {showOverviewLink && (
          <TouchableOpacity onPress={() => router.push('/gassi' as never)} accessibilityRole="link" hitSlop={10}>
            <Text style={s.link}>{t('overview')}</Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={s.rings}>
        {ringDogs.map((id, i) => {
          const dog = dogs.find(d => d.id === id);
          const goal = resolveGoal(week.goals, id, dog?.birth_date ?? null, now);
          const p = weekProgress(week.walks, id, goal, now);
          const pct = Math.round(p.ratio * 100);
          const done = formatAmount(p.done, goal.unit === 'none' ? 'min' : goal.unit, comma);
          const target = goal.unit === 'none' ? '' : formatTarget(goal.target, goal.unit, comma);
          return (
            <TouchableOpacity key={id} style={s.ringItem} onPress={() => router.push(`/gassi/goal/${id}` as never)}
              accessibilityRole="button"
              accessibilityLabel={goal.unit === 'none' ? t('ringNoGoalA11y', { name: dogName(id), done }) : t('ringA11y', { name: dogName(id), done, target, pct })}>
              <View style={s.ring}>
                <Ring ratio={p.ratio} color={RING_COLORS[i % RING_COLORS.length]} />
                <Text style={s.ringPct}>{goal.unit === 'none' ? '–' : `${pct}%`}</Text>
              </View>
              <View style={{ flexShrink: 1 }}>
                <Text style={s.ringName} numberOfLines={1}>{dogName(id)}</Text>
                <Text style={s.ringSub} numberOfLines={2}>{goal.unit === 'none' ? done : t('ringOf', { done, target })}</Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>

      {running || storedActive ? (
        <TouchableOpacity style={s.startBtn} onPress={() => router.push('/gassi/run' as never)} accessibilityRole="button" testID="gassi-home-open">
          <Text style={s.startText}>
            {running ? t('running', { time: formatClock((now - running.startedAt - pausedMsAt(running, now)) / 1000) }) : t('openWalk')}
          </Text>
        </TouchableOpacity>
      ) : (
        <>
          <View style={s.btnRow}>
            <TouchableOpacity style={[s.startBtn, { flex: 1 }]} onPress={() => go(startDogs)}
              accessibilityRole="button" accessibilityHint={t('withDogs', { names: startDogs.map(dogName).join(' + ') })} testID="gassi-home-start">
              <Text style={s.startText}>{`🐾  ${t('start')}`}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.dogsBtn} onPress={() => setPicker(true)} accessibilityRole="button" testID="gassi-home-dogs">
              <Text style={s.dogsText}>{`${t('dogsBtn')} ▾`}</Text>
            </TouchableOpacity>
          </View>
          <Text style={[s.muted, { marginTop: 8 }]} numberOfLines={2}>{t('withDogs', { names: startDogs.map(dogName).join(' + ') })}</Text>
          <TouchableOpacity testID="gassi-home-route" accessibilityRole="button" style={s.routeRow} onPress={() => setPlanPicker(true)}
            accessibilityLabel={`${tp('gassiPickTitle')}: ${plan ? plan.name : tp('pickNone')}`}>
            <Ionicons name="map-outline" size={16} color={plan ? C.accent : C.textMuted} />
            <Text style={s.routeText} numberOfLines={1}>
              {plan ? <><Text style={{ fontWeight: '800' }}>{plan.name}</Text>{` · ${formatKm(routeLengthM(plan.points, plan.shape), comma)} km`}</> : tp('pickNone')}
            </Text>
            <Text style={s.routeLink}>{`${plan ? tp('change') : tp('choose')} ▾`}</Text>
          </TouchableOpacity>
        </>
      )}
      <Modal visible={planPicker} transparent animationType="slide" onRequestClose={() => setPlanPicker(false)}>
        <Pressable style={s.backdrop} onPress={() => setPlanPicker(false)} accessibilityLabel={t('cancel')} />
        <View style={s.sheet}>
          <Text style={s.sheetTitle} accessibilityRole="header">{tp('gassiPickTitle')}</Text>
          <ScrollView style={{ maxHeight: 420 }}>
            <RoutePlanPicker plans={routePlans} selectedId={plan?.id ?? null} onSelect={choosePlan} t={tp} comma={comma} paceSecPerKm={null} max={6}
              onNew={() => { setPlanPicker(false); router.push('/strecken?new=1&pick=gassi&ctx=gassi' as never); }}
              onAll={() => { setPlanPicker(false); router.push('/strecken?pick=gassi&ctx=gassi' as never); }} />
          </ScrollView>
          <TouchableOpacity style={s.cancelBtn} onPress={() => setPlanPicker(false)} accessibilityRole="button">
            <Text style={s.cancelText}>{t('cancel')}</Text>
          </TouchableOpacity>
        </View>
      </Modal>
      <GassiDogPicker key={picker ? 'open' : 'closed'} visible={picker} dogs={dogs} initial={startDogs} t={t} onClose={() => setPicker(false)} onGo={go} />
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: '#0d1514', borderColor: '#1d3330', borderWidth: 1, borderRadius: 22, padding: 16, marginBottom: 24 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  title: { color: C.white, fontSize: 16, fontWeight: '800' },
  muted: { color: C.textMuted, fontSize: 12.5, lineHeight: 17 },
  link: { color: C.accent, fontSize: 13, fontWeight: '700' },
  rings: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginVertical: 14 },
  ringItem: { flexDirection: 'row', alignItems: 'center', gap: 10, flexBasis: '46%', flexGrow: 1, minHeight: 58 },
  ring: { width: 58, height: 58, alignItems: 'center', justifyContent: 'center' },
  ringPct: { color: C.white, fontSize: 13, fontWeight: '800' },
  ringName: { color: C.white, fontSize: 14.5, fontWeight: '800' },
  ringSub: { color: C.textMuted, fontSize: 12, marginTop: 2 },
  btnRow: { flexDirection: 'row', gap: 8 },
  startBtn: { minHeight: 52, borderRadius: 26, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  startText: { color: C.accentText, fontSize: 16, fontWeight: '800' },
  dogsBtn: { minHeight: 52, borderRadius: 26, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  dogsText: { color: C.white, fontSize: 14, fontWeight: '700' },
  routeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, minHeight: 44, paddingHorizontal: 12, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.05)' },
  routeText: { color: C.white, fontSize: 13, flex: 1 },
  routeLink: { color: C.textMuted, fontSize: 12.5, fontWeight: '700' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { backgroundColor: '#121817', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 34 },
  sheetTitle: { color: C.white, fontSize: 19, fontWeight: '800', marginBottom: 4 },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  pickName: { color: C.white, fontSize: 16, fontWeight: '600' },
  cancelBtn: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  cancelText: { color: C.textMuted, fontSize: 15, fontWeight: '600' },
});
