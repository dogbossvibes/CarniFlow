import { Fragment, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import type { AppLocale } from '@/i18n/config';
import { formatDate } from '@/i18n/format';
import { useSession } from '@/hooks/useSession';
import { useTrainingFeed } from '@/hooks/useTrainingFeed';
import type { Dog } from '@/types';
import { hapticTap } from '@/features/tracking/utils/haptics';
import { useGassiT, type GassiT } from './i18n';
import { formatAmount, formatClock, formatTarget, MAX_DOGS_PER_WALK, resolveGoal, weekStartMs } from './model';
import { getActiveWalk, loadStoredWalk, pausedMsAt, subscribeActiveWalk } from './recorder';
import { getLastDogs, pickStartDogs, setLastDogs } from './settings';
import { useGassiWeek } from './useGassiWeek';
import { autoGoal, ringsForDog, trainingItemsFromFeed, type Ring as ActivityRing, type RingKind } from './activity';
import { routeLengthM, type RoutePlan } from '@/features/route-plans/model';
import { getGassiPlanChoice, listRoutePlans, setGassiPlanChoice, takePickedRoutePlanInfo } from '@/features/route-plans/storage';
import { RoutePlanPicker } from '@/features/route-plans/RoutePlanPicker';
import { useRoutePlansT } from '@/features/route-plans/i18n';
import { formatKm } from '@/features/zughund/ui';
import { useBottomPaddingAboveSystemBar } from '@/lib/safeAreaEdges';

// Startseiten-Karte «Gassi»: ein Tipp startet den Spaziergang mit den zuletzt gewählten
// Hunden. Aktivitätsringe je Hund (Variante A, 13.12.2026): Spazieren aussen, Training und
// Zughundesport innen, nur wenn ein Ziel gesetzt ist oder der Hund das kürzlich gemacht hat.
// Tipp auf einen Hund öffnet die Details mit «Ziele ändern». Nur lesend; der Start selbst
// passiert im Spaziergang-Bildschirm (dort auch die Sperre gegen zwei Aufnahmen).

export const KIND_COLORS: Record<RingKind, string> = { walk: C.accent, training: '#a78bfa', pull: '#ff9f43' };
const KIND_LABEL = { walk: 'kindWalk', training: 'kindTraining', pull: 'kindPullShort' } as const;

/** Bis zu drei Ringe ineinander (aussen zuerst). */
export function MultiRing({ rings, size = 64, stroke = 6 }: { rings: readonly Pick<ActivityRing, 'kind' | 'ratio'>[]; size?: number; stroke?: number }) {
  const c = size / 2;
  return (
    <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
      {rings.map((ring, i) => {
        const r = c - stroke / 2 - i * (stroke + 2);
        if (r <= stroke) return null;
        const circ = 2 * Math.PI * r;
        const shown = Math.max(0, Math.min(1, ring.ratio));
        const color = KIND_COLORS[ring.kind];
        return (
          <Fragment key={ring.kind}>
            <Circle cx={c} cy={c} r={r} stroke={color} strokeOpacity={0.18} strokeWidth={stroke} fill="none" />
            {shown > 0 && (
              <Circle cx={c} cy={c} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round"
                strokeDasharray={`${circ} ${circ}`} strokeDashoffset={circ * (1 - shown)} transform={`rotate(-90 ${c} ${c})`} />
            )}
          </Fragment>
        );
      })}
    </Svg>
  );
}

/** «4:15 h / 5 h», «1 / 3 Einh.», «9 / 10 km». */
export function ringValue(ring: ActivityRing, t: GassiT, comma: boolean): string {
  if (ring.kind === 'training') return t('trainingOf', { done: Math.round(ring.done), target: ring.target });
  const unit = ring.kind === 'pull' ? 'km' : ring.unit === 'none' ? 'min' : ring.unit as 'min' | 'km';
  const done = formatAmount(ring.done, unit, comma);
  if (ring.target <= 0) return done;
  return t('amountOf', { done, target: formatTarget(ring.target, unit, comma) });
}

export function weekRangeLabel(nowMs: number, locale: AppLocale): string {
  const start = new Date(weekStartMs(nowMs));
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  const withMonth: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
  // «7.–13. Dez.» bzw. «30. Nov. – 6. Dez.», wenn die Woche über einen Monatswechsel geht.
  if (start.getMonth() === end.getMonth()) return `${formatDate(start, { day: 'numeric' }, locale)}–${formatDate(end, withMonth, locale)}`;
  return `${formatDate(start, withMonth, locale)} – ${formatDate(end, withMonth, locale)}`;
}

/** Auswahl der Hunde (bis 4). Reine Darstellung, die Wahl gibt der Aufrufer weiter. */
export function GassiDogPicker({ visible, dogs, initial, t, onClose, onGo }: {
  visible: boolean; dogs: readonly Dog[]; initial: readonly string[]; t: GassiT;
  onClose: () => void; onGo: (ids: string[]) => void;
}) {
  const sheetPadBottom = useBottomPaddingAboveSystemBar(34);
  // Startwert bei jedem Öffnen: der Aufrufer setzt einen neuen key, dann beginnt die Auswahl frisch.
  const [sel, setSel] = useState<string[]>(() => [...initial]);
  const atMax = sel.length >= MAX_DOGS_PER_WALK;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel={t('cancel')} />
      <View style={[s.sheet, { paddingBottom: sheetPadBottom }]}>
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

/** Details eines Hundes: grosse Ringe je Art mit Zahlen und «Ziele ändern». */
export function GassiActivitySheet({ dogId, dogs, ringDogs, ringsByDog, t, comma, onPick, onClose, onEdit }: {
  dogId: string | null; dogs: readonly Dog[]; ringDogs: readonly string[]; ringsByDog: Readonly<Record<string, ActivityRing[]>>;
  t: GassiT; comma: boolean; onPick: (id: string) => void; onClose: () => void; onEdit: (id: string) => void;
}) {
  const sheetPadBottom = useBottomPaddingAboveSystemBar(34);
  const name = (id: string) => dogs.find(d => d.id === id)?.name ?? '—';
  const rings = dogId ? ringsByDog[dogId] ?? [] : [];
  return (
    <Modal visible={!!dogId} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel={t('cancel')} />
      <View style={[s.sheet, { paddingBottom: sheetPadBottom }]}>
        {dogId && (
          <>
            <Text style={s.sheetTitle} accessibilityRole="header">{t('sheetTitle', { name: name(dogId) })}</Text>
            {ringDogs.length > 1 && (
              <View style={s.chips} accessibilityRole="tablist">
                {ringDogs.map(id => {
                  const on = id === dogId;
                  return (
                    <TouchableOpacity key={id} style={[s.chip, on && s.chipOn]} onPress={() => { hapticTap(); onPick(id); }}
                      accessibilityRole="tab" accessibilityState={{ selected: on }}>
                      <Text style={[s.chipText, on && s.chipTextOn]} numberOfLines={1}>{name(id)}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
            <View style={s.bigRow}>
              {rings.map(r => (
                <View key={r.kind} style={s.bigItem} accessible accessibilityLabel={`${t(r.kind === 'pull' ? 'kindPull' : KIND_LABEL[r.kind])}: ${ringValue(r, t, comma)}`}>
                  <View style={s.bigRing}>
                    <MultiRing rings={[r]} size={84} stroke={8} />
                    <Text style={s.bigPct}>{r.target > 0 ? `${Math.round(r.ratio * 100)}%` : '–'}</Text>
                  </View>
                  <Text style={s.bigKind} numberOfLines={1}>{t(KIND_LABEL[r.kind])}</Text>
                  <Text style={s.bigVal} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{ringValue(r, t, comma)}</Text>
                </View>
              ))}
            </View>
            <TouchableOpacity style={[s.startBtn, { marginTop: 16 }]} onPress={() => onEdit(dogId)} accessibilityRole="button" testID="gassi-sheet-edit">
              <Text style={s.startText}>{`✎  ${t('editGoals')}`}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.cancelBtn} onPress={onClose} accessibilityRole="button">
              <Text style={s.cancelText}>{t('close')}</Text>
            </TouchableOpacity>
          </>
        )}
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
  const sheetPadBottom = useBottomPaddingAboveSystemBar(34);
  const { session } = useSession();
  const uid = session?.user?.id ?? null;
  const comma = locale !== 'en';
  const week = useGassiWeek(uid);
  const active = useSyncExternalStore(subscribeActiveWalk, getActiveWalk, getActiveWalk);
  const [storedActive, setStoredActive] = useState(false);
  const [saved, setSaved] = useState<string[]>([]);
  const [picker, setPicker] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const { feed } = useTrainingFeed();
  const training = useMemo(() => trainingItemsFromFeed(feed), [feed]);
  const [now, setNow] = useState(() => Date.now());
  // Freiwillig geplante Strecke (zuletzt gewählte bleibt gewählt; Standard: ohne).
  const tp = useRoutePlansT();
  const [routePlans, setRoutePlans] = useState<RoutePlan[]>([]);
  const [planChoice, setPlanChoice] = useState<string | null>(null);
  const [planPicker, setPlanPicker] = useState(false);
  // Nach «Strecke bearbeiten» bzw. «Neue zeichnen» kurz «Strecke gespeichert» zeigen.
  const [savedNote, setSavedNote] = useState(false);
  useEffect(() => {
    if (!savedNote) return;
    const id = setTimeout(() => setSavedNote(false), 4000);
    return () => clearTimeout(id);
  }, [savedNote]);

  // Beim Öffnen: zuletzt gewählte Hunde und ob noch ein unterbrochener Spaziergang wartet.
  useFocusEffect(useCallback(() => {
    if (!uid) return;
    let alive = true;
    void getLastDogs(uid).then(v => { if (alive) setSaved(v); });
    void loadStoredWalk().then(w => { if (alive) setStoredActive(!!w && w.userId === uid); }).catch(() => {});
    const picked = takePickedRoutePlanInfo('gassi');
    if (picked?.saved) setSavedNote(true);
    void (async () => {
      if (picked) await setGassiPlanChoice(uid, picked.id);
      const [list, choice] = await Promise.all([listRoutePlans(uid), getGassiPlanChoice(uid)]);
      if (alive) { setRoutePlans(list); setPlanChoice(choice); }
    })();
    setNow(Date.now());
    return () => { alive = false; };
  }, [uid]));

  // Beendet, aber noch nicht gespeichert: nicht als «läuft» zeigen, sondern «Zum Spaziergang».
  const mine = (active && active.userId === uid) ? active : null;
  const running = mine && mine.endedAt == null ? mine : null;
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

  // Bestehende Strecke direkt im Zeichen-Bildschirm öffnen (gleiche Liste wie Zughundesport).
  const editPlan = useCallback((id: string) => {
    hapticTap();
    setPlanPicker(false);
    router.push(`/strecken?edit=${encodeURIComponent(id)}&pick=gassi&ctx=gassi` as never);
  }, [router]);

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
  const ringsByDog: Record<string, ActivityRing[]> = {};
  for (const id of ringDogs) {
    const dog = dogs.find(d => d.id === id);
    ringsByDog[id] = ringsForDog(id, resolveGoal(week.goals, id, dog?.birth_date ?? null, now, autoGoal(dog, now)), week.walks, training, week.pulls, now);
  }
  const kindsShown = (['walk', 'training', 'pull'] as const).filter(k => ringDogs.some(id => ringsByDog[id]?.some(r => r.kind === k)));
  return (
    <View style={[s.card, style]} testID="gassi-home-card">
      <View style={s.head}>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>{t(kindsShown.length > 1 ? 'activityTitle' : 'cardTitle')}</Text>
          <Text style={s.muted}>{weekRangeLabel(now, locale)}</Text>
        </View>
        {showOverviewLink && (
          <TouchableOpacity onPress={() => router.push('/gassi' as never)} accessibilityRole="link" hitSlop={10}>
            <Text style={s.link}>{t('overview')}</Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={s.rings}>
        {ringDogs.map(id => {
          const rings = ringsByDog[id] ?? [];
          const walk = rings[0];
          const multi = rings.length > 1;
          const pct = (r: ActivityRing) => Math.round(r.ratio * 100);
          const parts = rings.map(r => t('partA11y', { kind: t(KIND_LABEL[r.kind]), pct: r.target > 0 ? pct(r) : 0 })).join(', ');
          return (
            <TouchableOpacity key={id} style={s.ringItem} onPress={() => { hapticTap(); setDetail(id); }}
              accessibilityRole="button" accessibilityLabel={t('ringsA11y', { name: dogName(id), parts })} testID={`gassi-home-ring-${id}`}>
              <View style={[s.ring, multi && s.ringMulti]}>
                {walk && <MultiRing rings={rings} size={multi ? 64 : 58} />}
                {!multi && walk && <Text style={s.ringPct}>{walk.target > 0 ? `${pct(walk)}%` : '–'}</Text>}
              </View>
              <View style={{ flexShrink: 1, minWidth: 0 }}>
                <Text style={s.ringName} numberOfLines={1}>{dogName(id)}</Text>
                {multi ? (
                  <Text style={s.ringSub} numberOfLines={1}>
                    {rings.map((r, i) => (
                      <Text key={r.kind} style={{ color: KIND_COLORS[r.kind], fontWeight: '700' }}>{`${i ? ' ' : ''}${r.target > 0 ? pct(r) : '–'}`}</Text>
                    ))}
                    <Text>{' %'}</Text>
                  </Text>
                ) : walk ? (
                  <Text style={s.ringSub} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{ringValue(walk, t, comma)}</Text>
                ) : null}
              </View>
            </TouchableOpacity>
          );
        })}
      </View>
      <View style={s.legend}>
        {kindsShown.length > 1 && kindsShown.map(k => (
          <View key={k} style={s.legendItem}>
            <View style={[s.legendDot, { backgroundColor: KIND_COLORS[k] }]} />
            <Text style={s.legendText}>{t(k === 'pull' ? 'kindPull' : KIND_LABEL[k])}</Text>
          </View>
        ))}
        <TouchableOpacity style={{ marginLeft: 'auto' }} onPress={() => { hapticTap(); setDetail(ringDogs[0] ?? null); }}
          accessibilityRole="button" hitSlop={10} testID="gassi-home-goals">
          <Text style={s.goalsLink}>{`✎ ${t('goalsLink')}`}</Text>
        </TouchableOpacity>
      </View>

      {running || mine || storedActive ? (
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
          {plan ? (
            <View style={s.routeBox} testID="gassi-home-route-box">
              <View style={s.routeTop}>
                <Ionicons name="map-outline" size={16} color={C.accent} />
                <Text style={s.routeText} numberOfLines={1}>
                  <Text style={{ fontWeight: '800' }}>{plan.name}</Text>{` · ${formatKm(routeLengthM(plan.points, plan.shape), comma)} km`}
                </Text>
              </View>
              <View style={s.routeBtns}>
                <TouchableOpacity testID="gassi-home-route-edit" accessibilityRole="button" accessibilityLabel={tp('editA11y', { name: plan.name })}
                  style={s.routeEdit} onPress={() => editPlan(plan.id)}>
                  <Ionicons name="pencil" size={14} color={C.accent} />
                  <Text style={s.routeEditText} numberOfLines={1}>{tp('editRoute')}</Text>
                </TouchableOpacity>
                <TouchableOpacity testID="gassi-home-route" accessibilityRole="button" style={s.routeSwitch} onPress={() => setPlanPicker(true)}
                  accessibilityLabel={`${tp('gassiPickTitle')}: ${plan.name}, ${tp('switchRoute')}`}>
                  <Text style={s.routeLink} numberOfLines={1}>{`${tp('switchRoute')} ▾`}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <TouchableOpacity testID="gassi-home-route" accessibilityRole="button" style={s.routeRow} onPress={() => setPlanPicker(true)}
              accessibilityLabel={`${tp('gassiPickTitle')}: ${tp('pickNone')}`}>
              <Ionicons name="map-outline" size={16} color={C.textMuted} />
              <Text style={s.routeText} numberOfLines={1}>{tp('pickNone')}</Text>
              <Text style={s.routeLink}>{`${tp('choose')} ▾`}</Text>
            </TouchableOpacity>
          )}
          {savedNote ? (
            <View style={s.savedNote} testID="gassi-home-route-saved" accessibilityLiveRegion="polite">
              <Ionicons name="checkmark-circle" size={18} color={C.accent} />
              <View style={{ flex: 1 }}>
                <Text style={s.savedTitle}>{tp('savedToast')}</Text>
                <Text style={s.savedSub}>{tp('savedToastSub')}</Text>
              </View>
            </View>
          ) : null}
        </>
      )}
      <Modal visible={planPicker} transparent animationType="slide" onRequestClose={() => setPlanPicker(false)}>
        <Pressable style={s.backdrop} onPress={() => setPlanPicker(false)} accessibilityLabel={t('cancel')} />
        <View style={[s.sheet, { paddingBottom: sheetPadBottom }]}>
          <Text style={s.sheetTitle} accessibilityRole="header">{tp('gassiPickTitle')}</Text>
          <ScrollView style={{ maxHeight: 420 }}>
            <RoutePlanPicker plans={routePlans} selectedId={plan?.id ?? null} onSelect={choosePlan} t={tp} comma={comma} paceSecPerKm={null} max={6}
              onNew={() => { setPlanPicker(false); router.push('/strecken?new=1&pick=gassi&ctx=gassi' as never); }}
              onAll={() => { setPlanPicker(false); router.push('/strecken?pick=gassi&ctx=gassi' as never); }}
              onEdit={editPlan} linkedHint={tp('linkedHintGassi')} />
          </ScrollView>
          <TouchableOpacity style={s.cancelBtn} onPress={() => setPlanPicker(false)} accessibilityRole="button">
            <Text style={s.cancelText}>{t('cancel')}</Text>
          </TouchableOpacity>
        </View>
      </Modal>
      <GassiActivitySheet dogId={detail} dogs={dogs} ringDogs={ringDogs} ringsByDog={ringsByDog} t={t} comma={comma}
        onPick={setDetail} onClose={() => setDetail(null)}
        onEdit={id => { setDetail(null); router.push(`/gassi/goal/${id}` as never); }} />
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
  ringMulti: { width: 64, height: 64 },
  legend: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginTop: -4, marginBottom: 12, minHeight: 24 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { color: C.textMuted, fontSize: 11.5 },
  goalsLink: { color: C.accent, fontSize: 13, fontWeight: '700' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  chip: { paddingHorizontal: 12, minHeight: 34, justifyContent: 'center', borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.08)' },
  chipOn: { backgroundColor: C.accent },
  chipText: { color: C.white, fontSize: 13, fontWeight: '700' },
  chipTextOn: { color: C.accentText },
  bigRow: { flexDirection: 'row', justifyContent: 'space-around', marginTop: 18 },
  bigItem: { alignItems: 'center', flex: 1, minWidth: 0 },
  bigRing: { width: 84, height: 84, alignItems: 'center', justifyContent: 'center' },
  bigPct: { color: C.white, fontSize: 16, fontWeight: '800' },
  bigKind: { color: C.white, fontSize: 13.5, fontWeight: '800', marginTop: 8 },
  bigVal: { color: C.textMuted, fontSize: 12.5, marginTop: 2 },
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
  routeBox: { marginTop: 10, padding: 10, paddingLeft: 12, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.05)', gap: 8 },
  routeTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  routeBtns: { flexDirection: 'row', gap: 8 },
  routeEdit: { flex: 1, minHeight: 44, borderRadius: 22, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 12, backgroundColor: 'rgba(0,255,204,0.12)', borderWidth: 1, borderColor: 'rgba(0,255,204,0.35)' },
  routeEditText: { color: C.accent, fontSize: 13, fontWeight: '800', flexShrink: 1 },
  routeSwitch: { minHeight: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, backgroundColor: 'rgba(255,255,255,0.06)' },
  savedNote: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, padding: 10, borderRadius: 12, backgroundColor: 'rgba(0,255,204,0.08)', borderWidth: 1, borderColor: 'rgba(0,255,204,0.3)' },
  savedTitle: { color: C.white, fontSize: 13, fontWeight: '800' },
  savedSub: { color: C.textMuted, fontSize: 12, marginTop: 1 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { backgroundColor: '#121817', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 34 },
  sheetTitle: { color: C.white, fontSize: 19, fontWeight: '800', marginBottom: 4 },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  pickName: { color: C.white, fontSize: 16, fontWeight: '600' },
  cancelBtn: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  cancelText: { color: C.textMuted, fontSize: 15, fontWeight: '600' },
});
