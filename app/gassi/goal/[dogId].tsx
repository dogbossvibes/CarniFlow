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
  clampGoal, currentStreak, dailyAmounts, defaultGoal, formatAmount, formatTarget, GOAL_LIMITS, longestStreak, resolveGoal,
  ROUTE_MODES, weekProgress, type GoalUnit, type RouteMode, type WalkGoal,
} from '@/features/gassi/model';
import { getRouteMode, saveGoal, setRouteMode } from '@/features/gassi/settings';
import { reminderEnabled, setReminderEnabled } from '@/features/gassi/reminder';
import { refreshGoalReminder, setGoalInWeek, useGassiWeek } from '@/features/gassi/useGassiWeek';

// Wochenziel je Hund (Minuten, km oder kein Ziel), Woche Mo–So. Dazu zwei Einstellungen,
// die für alle Hunde gelten: Sonntags-Erinnerung (freiwillig) und wie viel der Route
// gespeichert wird (Standard: ohne Heimzone). Schreibt nur das eigene Ziel und lokale Einstellungen.

const UNITS: { unit: GoalUnit; key: GassiKey }[] = [
  { unit: 'min', key: 'unitMin' }, { unit: 'km', key: 'unitKm' }, { unit: 'none', key: 'unitNone' },
];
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
  const [draft, setDraft] = useState<WalkGoal | null>(null);
  const birth = dog?.birth_date ?? null;
  const goal = draft ?? resolveGoal(week.goals, dogId ?? '', birth, now);
  const [saving, setSaving] = useState(false);
  const [offline, setOffline] = useState(false);
  const [reminder, setReminder] = useState(false);
  const [reminderDenied, setReminderDeniedState] = useState(false);
  const [routeMode, setRouteModeState] = useState<RouteMode | null>(null);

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
    if (unit === 'none') { setDraft({ unit: 'none', target: 0 }); return; }
    // Beim Wechsel einen sinnvollen Startwert setzen (Minuten nach Alter, km 10).
    const start = unit === 'min' ? defaultGoal(dog?.birth_date ?? null, now) : { unit: 'km' as const, target: 10 };
    setDraft(clampGoal(start));
  };
  const stepBy = (dir: 1 | -1) => {
    if (goal.unit === 'none') return;
    hapticTap();
    setDraft(clampGoal({ unit: goal.unit, target: goal.target + dir * GOAL_LIMITS[goal.unit].step }));
  };

  const save = async () => {
    if (!uid || !dogId) return;
    setSaving(true);
    const clean = clampGoal(goal);
    const ok = await saveGoal(uid, dogId, clean).catch(() => false);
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

  if (!dog) {
    return <SafeAreaView style={s.safe}><View style={s.center}><ActivityIndicator color={C.accent} /></View></SafeAreaView>;
  }

  const limits = goal.unit === 'none' ? null : GOAL_LIMITS[goal.unit];
  const changed = !!draft && (draft.unit !== stored?.unit || draft.target !== stored?.target);
  const isDefault = !stored && !draft;

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <View style={s.top}>
        <TouchableOpacity onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={t('back')} style={s.iconBtn}>
          <Ionicons name="chevron-back" size={24} color={C.white} />
        </TouchableOpacity>
        <Text style={s.title} accessibilityRole="header" numberOfLines={1}>{t('goalTitle', { name: dog.name })}</Text>
        <View style={s.iconBtn} />
      </View>
      <ScrollView contentContainerStyle={s.content}>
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
            {isDefault && <Text style={[s.muted, { marginTop: 8, textAlign: 'center' }]}>{t('startHint')}</Text>}
          </View>
        ) : (
          <View style={s.card}><Text style={s.muted}>{t('noGoalHint')}</Text></View>
        )}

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
        <TouchableOpacity style={[s.saveBtn, (!changed || saving) && { opacity: 0.5 }]} disabled={!changed || saving}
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
  saveBtn: { marginTop: 6, minHeight: 54, borderRadius: 27, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  saveText: { color: C.accentText, fontSize: 17, fontWeight: '800' },
});
