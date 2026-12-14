import { HelpButton } from '@/components/help/HelpButton';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { useSession } from '@/hooks/useSession';
import { useDogs } from '@/hooks/useDogs';
import { useHomeZones } from '@/features/home-zone/store';
import { hapticTap } from '@/features/tracking/utils/haptics';
import { useGassiT, type GassiKey } from '@/features/gassi/i18n';
import {
  autoGoal, ENERGIES, energyGoal, pickEnergyResult, PULL_LIMITS, suggestedEnergy, TRAINING_LIMITS, type Energy,
} from '@/features/gassi/activity';
import { KIND_COLORS } from '@/features/gassi/GassiHomeCard';
import {
  clampGoal, currentStreak, dailyAmounts, defaultGoal, formatAmount, formatTarget, GOAL_LIMITS, longestStreak, resolveGoal,
  ROUTE_MODES, weekProgress, type GoalUnit, type RouteMode, type WalkGoal,
} from '@/features/gassi/model';
import { getRouteMode, keepUntouched, saveGoal, setRouteMode, type GoalKeep } from '@/features/gassi/settings';
import { reminderEnabled, setReminderEnabled } from '@/features/gassi/reminder';
import { refreshGoalReminder, setGoalInWeek, useGassiWeek } from '@/features/gassi/useGassiWeek';

// Wochenziel je Hund (Minuten, km oder kein Ziel), Woche Mo–So. Dazu zwei Einstellungen,
// die für alle Hunde gelten: Sonntags-Erinnerung (freiwillig) und wie viel der Route
// gespeichert wird (Standard: ohne Heimzone). Schreibt nur das eigene Ziel und lokale Einstellungen.

const UNITS: { unit: GoalUnit; key: GassiKey }[] = [
  { unit: 'min', key: 'unitMin' }, { unit: 'km', key: 'unitKm' }, { unit: 'none', key: 'unitNone' },
];
const ENERGY_KEYS: Record<Energy, { label: GassiKey; hint: GassiKey }> = {
  calm: { label: 'energyCalm', hint: 'energyCalmHint' },
  medium: { label: 'energyMedium', hint: 'energyMediumHint' },
  active: { label: 'energyActive', hint: 'energyActiveHint' },
};
type ActMode = 'auto' | 'on' | 'off';
const ACT_MODES: { mode: ActMode; key: GassiKey }[] = [{ mode: 'auto', key: 'modeAuto' }, { mode: 'on', key: 'modeOn' }, { mode: 'off', key: 'modeOff' }];
const modeOf = (v: number | null | undefined): ActMode => (v === 0 ? 'off' : typeof v === 'number' && v > 0 ? 'on' : 'auto');

const ROUTE_KEYS: Record<RouteMode, { label: GassiKey; hint: GassiKey }> = {
  full: { label: 'routeFull', hint: 'routeFullHint' },
  noHome: { label: 'routeNoHome', hint: 'routeHint' },
  none: { label: 'routeNone', hint: 'routeNoneHint' },
};

export default function GassiGoalScreen() {
  const t = useGassiT();
  const { locale } = useT();
  const router = useRouter();
  const { dogId } = useLocalSearchParams<{ dogId: string }>();
  const { session } = useSession();
  const uid = session?.user?.id ?? null;
  const { dogs } = useDogs();
  const dog = dogs.find(d => d.id === dogId) ?? null;
  const week = useGassiWeek(uid);
  const zones = useHomeZones();
  const comma = locale !== 'en';
  const [now] = useState(() => Date.now());

  const stored = dogId ? week.goals[dogId] : undefined;
  const [draftState, setDraftState] = useState<WalkGoal | null>(null);
  // Erst ändern und speichern, wenn der Stand aus dem Konto gelesen ist. Sonst würde ein
  // Entwurf auf Basis der Startwerte die im Konto gesetzten Zusatzziele (Bewegungstyp,
  // Training, Zughund) mit «automatisch» überschreiben, z. B. auf einem zweiten Gerät.
  const ready = week.loaded;
  const draft = ready ? draftState : null;
  // Was auf dieser Seite bewusst gesetzt wurde. Nur das geht beim Speichern ins Konto.
  const [touched, setTouched] = useState<GoalKeep[]>([]);
  const setDraft = (next: WalkGoal | null, ...parts: GoalKeep[]) => {
    if (!ready && next !== null) return;
    setDraftState(next);
    if (next === null) setTouched([]); else setTouched(prev => [...new Set([...prev, ...parts])]);
  };
  const birth = dog?.birth_date ?? null;
  const goal = draft ?? resolveGoal(week.goals, dogId ?? '', birth, now, autoGoal(dog, now));
  const [saving, setSaving] = useState(false);
  const [offline, setOffline] = useState(false);
  const [reminder, setReminder] = useState(false);
  const [reminderDenied, setReminderDeniedState] = useState(false);
  const [routeMode, setRouteModeState] = useState<RouteMode | null>(null);
  const [energyApplied, setEnergyApplied] = useState<string | null>(null);
  // Richtwert in Minuten, der nur angeboten wird (Ziel in Kilometern oder «Kein Ziel»).
  const [energyOffer, setEnergyOffer] = useState<number | null>(null);

  useEffect(() => {
    if (!uid) return;
    void reminderEnabled(uid).then(setReminder);
    void getRouteMode(uid).then(setRouteModeState);
  }, [uid]);

  // Für die Wochenanzeige zählt das Ziel, das gerade eingestellt ist.
  // Ohne useMemo: der React Compiler merkt sich die Werte selbst.
  const p = weekProgress(week.walks, dogId ?? '', goal, now);
  const days = dailyAmounts(week.walks, dogId ?? '', goal.unit, now);
  const streak = currentStreak(week.walks, dogId ?? '', goal, now);
  const best = longestStreak(week.walks, dogId ?? '', goal);
  const maxDay = Math.max(1, ...days);
  const today = (new Date(now).getDay() + 6) % 7;

  const pickUnit = (unit: GoalUnit) => {
    hapticTap();
    if (unit === goal.unit) return;
    if (unit === 'none') { setDraft({ ...goal, unit: 'none', target: 0 }, 'goal'); return; }
    // Beim Wechsel einen sinnvollen Startwert setzen (Minuten nach Bewegungstyp bzw. Alter, km 10).
    const start = unit === 'min'
      ? (goal.energy ? energyGoal(goal.energy, dog?.birth_date ?? null, now) : autoGoal(dog, now))
      : { unit: 'km' as const, target: 10 };
    setDraft(clampGoal({ ...goal, unit: start.unit, target: start.target }), 'goal');
  };
  const stepBy = (dir: 1 | -1) => {
    if (goal.unit === 'none') return;
    hapticTap();
    setDraft(clampGoal({ ...goal, target: goal.target + dir * GOAL_LIMITS[goal.unit].step }), 'goal');
  };
  // Bewegungstyp antippen: Regeln in pickEnergyResult. Ein Ziel in Minuten geht auf den Richtwert;
  // ein Ziel in Kilometern bleibt, der Richtwert wird nur angeboten. Nochmals antippen wählt ab.
  const pickEnergy = (energy: Energy) => {
    if (!ready) return;
    hapticTap();
    const r = pickEnergyResult(goal, energy, dog?.birth_date ?? null, now);
    setDraft(r.goal, ...r.touched);
    setEnergyApplied(r.applied === null ? null : formatTarget(r.applied, 'min', comma));
    setEnergyOffer(r.offer);
  };
  const applyEnergyOffer = () => {
    if (energyOffer === null) return;
    hapticTap();
    setDraft(clampGoal({ ...goal, unit: 'min', target: energyOffer }), 'goal');
    setEnergyApplied(formatTarget(energyOffer, 'min', comma));
    setEnergyOffer(null);
  };
  const setAct = (field: 'training' | 'pullKm', mode: ActMode) => {
    hapticTap();
    const limits = field === 'training' ? TRAINING_LIMITS : PULL_LIMITS;
    const current = goal[field];
    const value = mode === 'off' ? 0 : mode === 'auto' ? null : (typeof current === 'number' && current > 0 ? current : limits.start);
    setDraft(clampGoal({ ...goal, [field]: value }), field);
  };
  const stepAct = (field: 'training' | 'pullKm', dir: 1 | -1) => {
    hapticTap();
    const limits = field === 'training' ? TRAINING_LIMITS : PULL_LIMITS;
    const current = goal[field];
    const base = typeof current === 'number' && current > 0 ? current : limits.start;
    setDraft(clampGoal({ ...goal, [field]: Math.min(limits.max, Math.max(limits.min, base + dir * limits.step)) }), field);
  };

  const save = async () => {
    if (!uid || !dogId || !ready) return;
    setSaving(true);
    let clean = clampGoal(goal);
    // Nur mitschicken, was hier bewusst gesetzt wurde. Alles andere bleibt im Konto, wie es
    // ist. Das gilt immer, auch wenn der Kontostand inzwischen gelesen wurde: Der Entwurf
    // kann vorher (ohne Netz) begonnen worden sein und kennt den Stand im Konto dann nicht.
    const keep = keepUntouched(touched);
    // Ziel nicht gewählt und noch kein eigenes vorhanden: «automatisch» bleiben, nicht den
    // gezeigten Richtwert als eigenes Ziel festschreiben (Review Charge 67 S1).
    if (!touched.includes('goal') && (!stored || stored.auto)) clean = clampGoal({ ...clean, auto: true });
    const ok = await saveGoal(uid, dogId, clean, keep).catch(() => false);
    setGoalInWeek(dogId, clean);
    setDraft(null);
    setSaving(false);
    void refreshGoalReminder(uid, dogs, t, comma).catch(() => {});
    if (!ok) { setOffline(true); return; }
    router.back();
  };

  const toggleReminder = async (on: boolean) => {
    if (!uid) return;
    const now2 = await setReminderEnabled(uid, on);
    setReminder(now2);
    setReminderDeniedState(on && !now2);
    if (now2) void refreshGoalReminder(uid, dogs, t, comma).catch(() => {});
  };

  const pickRoute = (mode: RouteMode) => {
    if (!uid) return;
    hapticTap();
    setRouteModeState(mode);
    void setRouteMode(uid, mode);
  };

  // Solange der Stand aus dem Konto nicht gelesen ist, sind Änderungen gesperrt (siehe `ready`).
  // Darum den Ladekreis zeigen statt einer Seite, die auf Tippen nicht reagiert.
  if (!dog || !ready) {
    return <SafeAreaView style={s.safe}><View style={s.center}><ActivityIndicator color={C.accent} /></View></SafeAreaView>;
  }

  const limits = goal.unit === 'none' ? null : GOAL_LIMITS[goal.unit];
  // Bei «automatisch» mit dem gezeigten Richtwert vergleichen (gespeichert sind nur Platzhalter).
  const storedShown = stored?.auto ? resolveGoal(week.goals, dogId ?? '', birth, now, autoGoal(dog, now)) : stored;
  const changed = !!draft && ((!!stored?.auto && touched.includes('goal')) || draft.unit !== storedShown?.unit || draft.target !== storedShown?.target
    || (draft.energy ?? null) !== (stored?.energy ?? null) || (draft.training ?? null) !== (stored?.training ?? null)
    || (draft.pullKm ?? null) !== (stored?.pullKm ?? null));
  const suggested = suggestedEnergy(dog.breed, dog.gender);
  const energyShown = goal.energy ?? null;

  // Hinweis «Richtwert» zeigen, solange kein eigenes Spazier-Ziel gilt und keines gewählt wird.
  const isDefault = (!stored || !!stored.auto) && !touched.includes('goal');

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <View style={s.top}>
        <TouchableOpacity onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={t('back')} style={s.iconBtn}>
          <Ionicons name="chevron-back" size={24} color={C.white} />
        </TouchableOpacity>
        <Text style={s.title} accessibilityRole="header" numberOfLines={1}>{t('goalTitle', { name: dog.name })}</Text>
        <View style={s.iconBtn}><HelpButton topicId="activity_rings" autoShow tint={C.white} /></View>
      </View>
      <ScrollView contentContainerStyle={s.content}>
        <View style={s.card}>
          <Text style={[s.lbl, { marginBottom: 8 }]}>{t('energyTitle', { name: dog.name })}</Text>
          <View accessibilityRole="radiogroup">
            {ENERGIES.map(e => {
              const on = energyShown === e;
              return (
                <TouchableOpacity key={e} style={[s.energyRow, on && s.energyOn]} onPress={() => pickEnergy(e)}
                  accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityHint={on ? t('energyDeselectHint') : undefined} testID={`gassi-energy-${e}`}>
                  <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={22} color={on ? C.accent : C.textMuted} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.val}>{t(ENERGY_KEYS[e].label)}</Text>
                    <Text style={s.muted}>{t(ENERGY_KEYS[e].hint)}</Text>
                  </View>
                  {!energyShown && suggested === e && <Text style={s.badge}>{t('energySuggested')}</Text>}
                  {on && <Ionicons name="close" size={18} color={C.textMuted} />}
                </TouchableOpacity>
              );
            })}
          </View>
          {energyOffer !== null && energyShown && goal.unit !== 'min' && (
            <View style={s.offerRow}>
              <Text style={[s.muted, { flex: 1 }]} accessibilityLiveRegion="polite">{t('energyOffer', { value: formatTarget(energyOffer, 'min', comma) })}</Text>
              <TouchableOpacity style={s.offerBtn} onPress={applyEnergyOffer} accessibilityRole="button" testID="gassi-energy-apply">
                <Text style={s.offerBtnText}>{t('energyUse')}</Text>
              </TouchableOpacity>
            </View>
          )}
          {energyApplied && <Text style={[s.muted, { marginTop: 6, color: C.accent }]} accessibilityLiveRegion="polite">{t('energyApplied', { value: energyApplied })}</Text>}
          <Text style={[s.note, { marginTop: 8 }]}>{t('energyNote')}</Text>
        </View>

        <Text style={[s.lbl, s.kindLbl]}><Text style={{ color: KIND_COLORS.walk }}>● </Text>{t('walkGoalTitle')}</Text>
        <View style={s.segment} accessibilityRole="radiogroup">
          {UNITS.map(u => {
            const on = goal.unit === u.unit;
            return (
              <TouchableOpacity key={u.unit} style={[s.segBtn, on && s.segOn]} onPress={() => pickUnit(u.unit)}
                accessibilityRole="radio" accessibilityState={{ selected: on }} testID={`gassi-goal-unit-${u.unit}`}>
                <Text style={[s.segText, on && s.segTextOn]}>{t(u.key)}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {goal.unit !== 'none' && limits ? (
          <View style={s.card}>
            <Text style={s.lbl}>{t('perWeek')}</Text>
            <View style={s.stepRow}>
              <TouchableOpacity style={[s.stepBtn, goal.target <= limits.min && { opacity: 0.4 }]} disabled={goal.target <= limits.min}
                onPress={() => stepBy(-1)} accessibilityRole="button" accessibilityLabel={t('less')} testID="gassi-goal-less">
                <Ionicons name="remove" size={26} color={C.white} />
              </TouchableOpacity>
              <Text style={s.big} accessibilityLiveRegion="polite" testID="gassi-goal-value">{formatTarget(goal.target, goal.unit, comma)}</Text>
              <TouchableOpacity style={[s.stepBtn, goal.target >= limits.max && { opacity: 0.4 }]} disabled={goal.target >= limits.max}
                onPress={() => stepBy(1)} accessibilityRole="button" accessibilityLabel={t('more')} testID="gassi-goal-more">
                <Ionicons name="add" size={26} color={C.white} />
              </TouchableOpacity>
            </View>
            <Text style={s.mutedC}>{t('perDay', { amount: formatAmount(goal.target / 7, goal.unit, comma) })}</Text>
            {isDefault && <Text style={[s.muted, { marginTop: 8, textAlign: 'center' }]}>{t(suggested ? 'startHintBreed' : 'startHint')}</Text>}
          </View>
        ) : (
          <View style={s.card}><Text style={s.muted}>{t('noGoalHint')}</Text></View>
        )}

        {([
          { field: 'training' as const, title: 'trainingTitle' as GassiKey, color: KIND_COLORS.training, limits: TRAINING_LIMITS },
          { field: 'pullKm' as const, title: 'pullTitle' as GassiKey, color: KIND_COLORS.pull, limits: PULL_LIMITS },
        ]).map(a => {
          const mode = modeOf(goal[a.field]);
          const value = typeof goal[a.field] === 'number' && (goal[a.field] as number) > 0 ? goal[a.field] as number : a.limits.start;
          const fmt = (n: number) => (a.field === 'training' ? (n === 1 ? t('sessionsOne') : t('sessions', { n })) : t('kmValue', { n }));
          return (
            <View key={a.field} style={s.card}>
              <Text style={[s.lbl, { marginBottom: 8 }]}><Text style={{ color: a.color }}>● </Text>{t(a.title)}</Text>
              <View style={s.segment} accessibilityRole="radiogroup">
                {ACT_MODES.map(m => {
                  const on = mode === m.mode;
                  return (
                    <TouchableOpacity key={m.mode} style={[s.segBtn, on && s.segOn]} onPress={() => setAct(a.field, m.mode)}
                      accessibilityRole="radio" accessibilityState={{ selected: on }} testID={`gassi-${a.field}-${m.mode}`}>
                      <Text style={[s.segText, on && s.segTextOn]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{t(m.key)}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {mode === 'on' ? (
                <View style={s.stepRow}>
                  <TouchableOpacity style={[s.stepBtn, value <= a.limits.min && { opacity: 0.4 }]} disabled={value <= a.limits.min}
                    onPress={() => stepAct(a.field, -1)} accessibilityRole="button" accessibilityLabel={t('less')}>
                    <Ionicons name="remove" size={26} color={C.white} />
                  </TouchableOpacity>
                  <Text style={s.mid} accessibilityLiveRegion="polite" testID={`gassi-${a.field}-value`}>{fmt(value)}</Text>
                  <TouchableOpacity style={[s.stepBtn, value >= a.limits.max && { opacity: 0.4 }]} disabled={value >= a.limits.max}
                    onPress={() => stepAct(a.field, 1)} accessibilityRole="button" accessibilityLabel={t('more')}>
                    <Ionicons name="add" size={26} color={C.white} />
                  </TouchableOpacity>
                </View>
              ) : (
                <Text style={[s.muted, { marginTop: 8 }]}>
                  {mode === 'off' ? t('offHint') : t('autoHint', { name: dog.name, value: fmt(a.limits.start) })}
                </Text>
              )}
            </View>
          );
        })}

        <View style={s.card}>
          <View style={s.rowBetween}>
            <Text style={s.lbl}>{t('thisWeek')}</Text>
            <Text style={s.val}>
              {goal.unit === 'none' ? formatAmount(p.done, 'min', comma) : `${formatAmount(p.done, goal.unit, comma)} · ${Math.round(p.ratio * 100)} %`}
            </Text>
          </View>
          <View style={s.bars} accessible accessibilityLabel={days.map((v, i) => `${t(`d${i}` as GassiKey)} ${formatAmount(v, goal.unit === 'none' ? 'min' : goal.unit, comma)}`).join(', ')}>
            {days.map((v, i) => (
              <View key={i} style={s.barCol}>
                <View style={s.barTrack}>
                  <View style={[s.barFill, { height: `${Math.round((v / maxDay) * 100)}%` }, i === today && { backgroundColor: C.accent }]} />
                </View>
                <Text style={[s.day, i === today && { color: C.white, fontWeight: '800' }]}>{t(`d${i}` as GassiKey)}</Text>
              </View>
            ))}
          </View>
          {goal.unit !== 'none' && (
            <>
              <Text style={[s.val, { marginTop: 12 }]}>{streak > 0 ? t('streakLine', { n: streak }) : t('streakNone')}</Text>
              {best > streak && <Text style={s.muted}>{t('bestStreak', { n: best })}</Text>}
            </>
          )}
        </View>

        <View style={s.card}>
          <View style={s.rowBetween}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={s.val}>{t('reminderLabel')}</Text>
              <Text style={s.muted}>{t('reminderHint')}</Text>
            </View>
            <Switch value={reminder} onValueChange={v => { void toggleReminder(v); }} trackColor={{ true: C.accentMid, false: C.borderLight }}
              thumbColor={reminder ? C.accent : '#ccc'} accessibilityLabel={t('reminderLabel')} />
          </View>
          {reminderDenied && <Text style={[s.warn, { marginTop: 6 }]}>{t('reminderDenied')}</Text>}
        </View>

        <View style={s.card}>
          <Text style={[s.lbl, { marginBottom: 8 }]}>{t('routeTitle')}</Text>
          <View accessibilityRole="radiogroup">
            {ROUTE_MODES.map(m => {
              const on = routeMode === m;
              return (
                <TouchableOpacity key={m} style={s.radioRow} onPress={() => pickRoute(m)}
                  accessibilityRole="radio" accessibilityState={{ selected: on }} testID={`gassi-route-${m}`}>
                  <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={22} color={on ? C.accent : C.textMuted} />
                  <Text style={[s.val, !on && { color: C.textMuted }]}>{t(ROUTE_KEYS[m].label)}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {routeMode && <Text style={[s.muted, { marginTop: 8 }]}>{t(ROUTE_KEYS[routeMode].hint)}</Text>}
          {routeMode === 'noHome' && zones && !zones.length && (
            <TouchableOpacity onPress={() => router.push('/home-zone' as never)} accessibilityRole="link" style={{ marginTop: 6 }}>
              <Text style={s.muted}>{t('noZoneInfo')} <Text style={s.link}>{t('setZone')}</Text></Text>
            </TouchableOpacity>
          )}
        </View>

        {offline && <Text style={[s.muted, { marginTop: 4 }]}>{t('savedOffline')}</Text>}
        <TouchableOpacity style={[s.saveBtn, (!changed || saving) && { opacity: 0.5 }]} disabled={!changed || saving || !ready}
          onPress={() => { void save().catch(() => { setSaving(false); Alert.alert(t('saveFailed')); }); }}
          accessibilityRole="button" testID="gassi-goal-save">
          {saving ? <ActivityIndicator color={C.accentText} /> : <Text style={s.saveText}>{t('save')}</Text>}
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
  title: { color: C.white, fontSize: 18, fontWeight: '800', flexShrink: 1 },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 20, paddingBottom: 48, gap: 12 },
  segment: { flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 14, padding: 4, gap: 4 },
  segBtn: { flex: 1, minHeight: 44, borderRadius: 11, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  segOn: { backgroundColor: C.accent },
  segText: { color: C.textMuted, fontSize: 13.5, fontWeight: '700' },
  segTextOn: { color: C.accentText },
  card: { backgroundColor: C.card, borderRadius: 18, padding: 16, borderWidth: 1, borderColor: C.border },
  lbl: { color: C.textMuted, fontSize: 11, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase' },
  stepRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: 10 },
  stepBtn: { width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },
  big: { color: C.white, fontSize: 40, fontWeight: '800', fontVariant: ['tabular-nums'] },
  muted: { color: C.textMuted, fontSize: 12.5, lineHeight: 17 },
  mutedC: { color: C.textMuted, fontSize: 13, textAlign: 'center' },
  warn: { color: C.warning, fontSize: 12.5, lineHeight: 17 },
  link: { color: C.accent, fontWeight: '700' },
  radioRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  val: { color: C.white, fontSize: 14.5, fontWeight: '700' },
  bars: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12, height: 90 },
  barCol: { flex: 1, alignItems: 'center' },
  barTrack: { flex: 1, width: 14, borderRadius: 7, backgroundColor: 'rgba(255,255,255,0.07)', justifyContent: 'flex-end', overflow: 'hidden' },
  barFill: { width: 14, borderRadius: 7, backgroundColor: 'rgba(0,255,204,0.55)' },
  day: { color: C.textMuted, fontSize: 11, marginTop: 4 },
  energyRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 12, marginBottom: 6, borderWidth: 1, borderColor: 'transparent' },
  energyOn: { borderColor: C.accent, backgroundColor: 'rgba(0,255,204,0.06)' },
  offerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6 },
  offerBtn: { minHeight: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, borderColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  offerBtnText: { color: C.accent, fontSize: 13, fontWeight: '700' },
  badge: { color: C.accent, fontSize: 11, fontWeight: '800', maxWidth: 90, textAlign: 'right' },
  note: { color: C.textMuted, fontSize: 11.5, lineHeight: 16 },
  kindLbl: { marginTop: 6, marginBottom: -4, paddingHorizontal: 4 },
  mid: { color: C.white, fontSize: 26, fontWeight: '800', fontVariant: ['tabular-nums'] },
  saveBtn: { marginTop: 6, minHeight: 54, borderRadius: 27, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  saveText: { color: C.accentText, fontSize: 17, fontWeight: '800' },
});
