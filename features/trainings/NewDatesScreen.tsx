import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { useToast } from '@/components/ui/Toast';
import { haptic } from '@/lib/haptics';
import { useT } from '@/i18n';
import { formatDate, formatTime } from '@/i18n/format';
import { listTrainerHubGroups } from '@/services/trainerHubService';
import { createBatch } from '@/services/trainingsService';
import { summarizeRecipients, type HubGroup } from '@/features/trainer-hub/model';
import { useTrainerWebT } from '@/features/trainer-hub/i18nWeb';
import { REMINDER_OPTIONS, reminderKey, type ReminderMinutes } from '@/features/training-groups/plans/reminder';
import { repeatStarts } from '@/features/training-groups/plans/repeat';
import { useTrainingsT } from './i18n';
import { SlotSheet } from '@/features/umfrage/SlotSheet';
import { addMinutes, chDate, fmtHM, minutesOf, parseCh } from '@/features/umfrage/createModel';
import type { NeuerTermin } from '@/types/umfrage';
import {
  addDates, CLOSE_OPTIONS, SEAT_MAX, validateBatch,
  type BatchForm, type CloseMinutes, type DurationMinutes,
} from './model';
import { SeatStepper } from './SeatStepper';
import { ts } from './styles';
import { AddressInput } from '@/features/address-search/AddressInput';

type Mode = 'fixed' | 'find';

/**
 * Termine ausgeben (Mockup trainerhub/mockup-termine-ausgeben.png, Bild 1): oben die Art
 * wählen. «Feste Termine» legt mehrere Trainingstage in mehreren eigenen Gruppen an, auf
 * Wunsch mit Anmeldung. «Datum finden» führt zur bestehenden Terminumfrage.
 */
export function NewDatesScreen({ now: nowProp }: { now?: number }) {
  const [now] = useState(() => nowProp ?? Date.now());
  const router = useRouter();
  const t = useTrainingsT();
  const tw = useTrainerWebT();
  const { t: tc } = useT();
  const { showToast, toast } = useToast();
  const [groups, setGroups] = useState<HubGroup[] | null>(null);
  const [mode, setMode] = useState<Mode>('fixed');
  const [picked, setPicked] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  // Blatt für einen Termin: null = zu, 'new' = neuer, Zahl = bestehender (Startzeit in ms) wird geändert.
  const [sheet, setSheet] = useState<'new' | number | null>(null);
  const [dates, setDates] = useState<number[]>([]);
  const [duration, setDuration] = useState<DurationMinutes>(90);
  const [meetingPoint, setMeetingPoint] = useState('');
  const [signup, setSignup] = useState(true);
  const [seats, setSeats] = useState<number | null>(null);
  const [close, setClose] = useState<CloseMinutes>(1440);
  const [reminder, setReminder] = useState<ReminderMinutes>(1440);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void listTrainerHubGroups().then(({ groups: list }) => {
      if (!alive) return;
      // Termine anlegen dürfen Leitung und Organisation (Server prüft nochmals).
      const own = list.filter(g => g.open && g.myRole !== 'trainer');
      setGroups(own);
      if (own.length === 1) setPicked([own[0].groupId]);
    });
    return () => { alive = false; };
  }, []);

  const people = useMemo(
    () => summarizeRecipients((groups ?? []).filter(g => picked.includes(g.groupId)), []).people,
    [groups, picked],
  );

  const back = () => { if (router.canGoBack()) router.back(); else router.replace('/trainer-hub'); };

  // Ein Termin als Von/Bis für das Blatt; die Länge gilt für alle Termine dieser Sendung.
  const slotOf = (at: number): NeuerTermin => {
    const d = new Date(at);
    const von = fmtHM(d);
    return { datum: chDate(d), von, bis: duration === null ? von : addMinutes(von, duration), ort: '' };
  };
  const saveSlot = (slot: NeuerTermin, another: boolean) => {
    const d = parseCh(slot.datum);
    const from = minutesOf(slot.von);
    if (!d || from === null) return;
    const to = minutesOf(slot.bis);
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(from / 60), from % 60).getTime();
    const edited = typeof sheet === 'number' ? sheet : null;
    setDates(list => addDates(list.filter(x => x !== edited), [start]));
    // Server erlaubt 15 bis 720 Minuten; kürzer gilt als «kein Ende».
    setDuration(to !== null && to - from >= 15 ? Math.min(to - from, 720) : null);
    setProblem(null);
    haptic.light();
    setSheet(another ? 'new' : null);
  };
  const repeat = (option: 'w4' | 'b4') => {
    const base = dates.length ? dates[dates.length - 1] : null;
    if (base === null) return;
    setDates(list => addDates(list, repeatStarts(base, option)));
  };

  const form: BatchForm = {
    groupIds: picked, title, startsAtMs: dates, durationMinutes: duration, meetingPoint,
    signup, seats, closeMinutes: close, reminderMinutes: reminder,
  };

  const send = async () => {
    const issue = validateBatch(form, Date.now());
    setProblem(issue ? t(`problem.${issue}`) : null);
    if (issue) return;
    setBusy(true);
    const res = await createBatch(form);
    setBusy(false);
    if ('error' in res) {
      haptic.error();
      setProblem(t(`err.${res.error}`));
      return;
    }
    haptic.success();
    showToast(t('sent', { plans: res.plans, notified: res.notified }));
    setTimeout(() => router.replace({ pathname: '/trainings/batch/[id]', params: { id: res.batchId } } as never), 900);
  };

  const goFind = () => {
    router.replace({ pathname: '/umfrage', params: { ...(picked.length ? { groupIds: picked.join(',') } : {}), ...(title.trim() ? { titel: title.trim().slice(0, 80) } : {}) } } as never);
  };

  const chip = (key: string, on: boolean, label: string, onPress: () => void, testID?: string) => (
    <TouchableOpacity key={key} style={[ts.chip, on && ts.chipOn]} onPress={onPress} accessibilityRole="radio"
      accessibilityState={{ selected: on }} testID={testID}>
      <Text style={[ts.chipTxt, on && ts.chipTxtOn]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={ts.safe} edges={['top', 'bottom']}>
      <View style={ts.header}>
        <TouchableOpacity style={ts.iconBtn} onPress={back} hitSlop={8} accessibilityRole="button" accessibilityLabel={tc('common.back')}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <View style={ts.flex}>
          <Text style={ts.headerTitle} accessibilityRole="header">{t('newTitle')}</Text>
          <Text style={ts.headerSub}>Trainer Hub</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={ts.content} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', backgroundColor: C.card, borderRadius: 16, padding: 4, borderWidth: 1, borderColor: C.border }}>
          {(['fixed', 'find'] as const).map(m => (
            <TouchableOpacity key={m} onPress={() => setMode(m)} accessibilityRole="tab" accessibilityState={{ selected: mode === m }}
              testID={`dates-mode-${m}`}
              style={{ flex: 1, minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6,
                backgroundColor: mode === m ? `${C.accent}1F` : 'transparent' }}>
              <Text style={{ textAlign: 'center', fontSize: 13, lineHeight: 17, fontWeight: mode === m ? '900' : '700', color: mode === m ? C.accent : C.muted }}>
                {`${m === 'fixed' ? '📌' : '🗳'} ${t(m === 'fixed' ? 'modeFixed' : 'modeFind')}`}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <Text style={[ts.hint, { marginTop: 8 }]}>{t(mode === 'fixed' ? 'modeFixedHint' : 'modeFindHint')}</Text>

        <Text style={ts.label}>{t('for')}</Text>
        {groups === null ? <ActivityIndicator color={C.accent} /> : null}
        {groups !== null && groups.length === 0 ? <Text style={ts.empty}>{t('noGroups')}</Text> : null}
        <View style={ts.chips}>
          {(groups ?? []).map(g => {
            const on = picked.includes(g.groupId);
            return (
              <TouchableOpacity key={g.groupId} style={[ts.chip, on && ts.chipOn]} testID={`dates-group-${g.groupId}`}
                onPress={() => setPicked(p => (on ? p.filter(id => id !== g.groupId) : [...p, g.groupId]))}
                accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                <Text style={[ts.chipTxt, on && ts.chipTxtOn]}>{`${on ? '✓ ' : ''}${g.title}`}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={ts.label}>{t('titleLabel')}</Text>
        <TextInput style={ts.input} value={title} onChangeText={v => setTitle(v.slice(0, 80))} maxLength={80}
          placeholder={t('titlePlaceholder')} placeholderTextColor={C.subtle} accessibilityLabel={t('titleLabel')} testID="dates-title" />

        {mode === 'find' ? (
          <View style={{ marginTop: 20 }}>
            <AnyvoButton label={t('findGo')} onPress={goFind} />
          </View>
        ) : (
          <>
            <Text style={ts.label}>{t('dates')}</Text>
            {dates.length === 0 ? <Text style={ts.hint}>{t('noDates')}</Text> : dates.map((at, i) => {
              const d = new Date(at);
              const from = formatTime(d);
              const to = duration === null ? null : formatTime(new Date(at + duration * 60000));
              return (
                <View key={at} style={st.slot} testID={`dates-item-${i}`}>
                  <TouchableOpacity style={st.slotBody} onPress={() => setSheet(at)} accessibilityRole="button" testID={`dates-edit-${i}`}
                    accessibilityLabel={`${t('editDate')}: ${formatDate(d, { weekday: 'long', day: 'numeric', month: 'long' })}, ${from}`}>
                    <View style={st.dayBox}>
                      <Text style={st.dayWd}>{formatDate(d, { weekday: 'short' }).replace('.', '').toUpperCase()}</Text>
                      <Text style={st.dayNr}>{d.getDate()}</Text>
                    </View>
                    <View style={ts.flex}>
                      <Text style={ts.rowTitle}>{to ? `${from} – ${to}` : from}</Text>
                      <Text style={ts.rowSub} numberOfLines={1}>{formatDate(d, { day: '2-digit', month: '2-digit', year: 'numeric' })}</Text>
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity style={st.slotX} onPress={() => setDates(list => list.filter(x => x !== at))} hitSlop={6}
                    accessibilityRole="button" accessibilityLabel={t('removeDate')}>
                    <Ionicons name="close" size={18} color={C.textMuted} />
                  </TouchableOpacity>
                </View>
              );
            })}
            <View style={[ts.chips, { marginTop: 8 }]}>
              <TouchableOpacity style={[ts.chip, ts.chipOn]} onPress={() => setSheet('new')} accessibilityRole="button" testID="dates-add">
                <Text style={[ts.chipTxt, ts.chipTxtOn]}>{t('addDate')}</Text>
              </TouchableOpacity>
              {dates.length > 0 ? chip('w4', false, t('repeatWeekly'), () => repeat('w4'), 'dates-repeat-w4') : null}
              {dates.length > 0 ? chip('b4', false, t('repeatBiweekly'), () => repeat('b4'), 'dates-repeat-b4') : null}
            </View>

            <Text style={ts.label}>{t('meetingPoint')}</Text>
            <AddressInput style={ts.input} value={meetingPoint} onChangeText={setMeetingPoint} maxLength={120} testID="dates-meeting-point"
              placeholder={t('meetingPlaceholder')} placeholderTextColor={C.subtle} accessibilityLabel={t('meetingPoint')} />

            <Text style={ts.label}>{t('settings')}</Text>
            <View style={ts.switchRow}>
              <Text style={[ts.switchTxt, ts.flex]}>{t('signupToggle')}</Text>
              <Switch value={signup} onValueChange={setSignup} trackColor={{ true: C.accent }} accessibilityLabel={t('signupToggle')} testID="dates-signup" />
            </View>
            {!signup ? <Text style={ts.hint}>{t('signupToggleHint')}</Text> : (
              <>
                <Text style={[ts.hint, { marginTop: 6, marginBottom: 6 }]}>{t('seats')}</Text>
                <SeatStepper value={seats} onChange={setSeats} max={SEAT_MAX} testID="dates-seats"
                  unitLabel={t('seatsUnit')} unlimitedLabel={t('seatsUnlimited')} minusLabel={t('seatsLess')} plusLabel={t('seatsMore')} />
                <Text style={[ts.hint, { marginTop: 10, marginBottom: 6 }]}>{t('close')}</Text>
                <View style={ts.chips}>
                  {CLOSE_OPTIONS.map(o => chip(String(o), close === o, t(`close.${o ?? 'none'}`), () => setClose(o)))}
                </View>
              </>
            )}
            <Text style={[ts.hint, { marginTop: 10, marginBottom: 6 }]}>{tw('reminderLabel')}</Text>
            <View style={ts.chips}>
              {REMINDER_OPTIONS.map(o => chip(String(o), reminder === o, tw(reminderKey(o)), () => setReminder(o)))}
            </View>
            {reminder !== null ? <Text style={[ts.hint, { marginTop: 6 }]}>{signup ? t('reminderSignupHint') : tw('reminderHint')}</Text> : null}
            <Text style={[ts.hint, { marginTop: 14 }]}>{t('privacyTrainer')}</Text>
          </>
        )}
      </ScrollView>

      {mode === 'fixed' ? (
        <View style={ts.footer}>
          {problem ? <Text style={[ts.hint, { color: C.danger }]} accessibilityRole="alert">{problem}</Text> : null}
          <AnyvoButton loading={busy} disabled={busy} onPress={() => void send()}
            label={picked.length === 0 ? t('sendNoGroup')
              : picked.length === 1 ? t('sendOne', { group: (groups ?? []).find(g => g.groupId === picked[0])?.title ?? '', people })
              : t('send', { groups: picked.length, people })} />
        </View>
      ) : null}
      <SlotSheet
        visible={sheet !== null}
        initial={typeof sheet === 'number' ? slotOf(sheet) : null}
        nr={typeof sheet === 'number' ? dates.indexOf(sheet) + 1 : dates.length + 1}
        title={t('slotTitle', { nr: typeof sheet === 'number' ? dates.indexOf(sheet) + 1 : dates.length + 1 })}
        taken={dates.map(at => chDate(new Date(at)))}
        places={[]}
        showPlace={false}
        defaultMinutes={duration}
        note={dates.length > (typeof sheet === 'number' ? 1 : 0) ? t('slotNote') : undefined}
        now={now}
        onClose={() => setSheet(null)}
        onSave={saveSlot}
      />
      {toast}
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  slot: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.border, marginBottom: 8 },
  slotBody: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10 },
  dayBox: { width: 44, height: 44, borderRadius: 12, backgroundColor: C.accentDim, alignItems: 'center', justifyContent: 'center' },
  dayWd: { fontSize: 10, color: C.accent, fontWeight: '800', opacity: 0.8 },
  dayNr: { fontSize: 17, color: C.accent, fontWeight: '800' },
  slotX: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
