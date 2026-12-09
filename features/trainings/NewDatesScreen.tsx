import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { DateField } from '@/components/ui/DateField';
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
import {
  addDates, CLOSE_OPTIONS, DURATION_OPTIONS, validateBatch,
  type BatchForm, type CloseMinutes, type DurationMinutes,
} from './model';
import { ts } from './styles';

type Mode = 'fixed' | 'find';
const SEAT_STEPS = [null, 5, 8, 10, 12, 15, 20] as const;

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
  const [day, setDay] = useState<Date | null>(null);
  const [time, setTime] = useState<Date | null>(null);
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

  const pendingStart = (() => {
    if (!day) return null;
    const d = new Date(day);
    d.setHours(time ? time.getHours() : 18, time ? time.getMinutes() : 0, 0, 0);
    return d.getTime();
  })();

  const addPending = () => {
    if (pendingStart === null) return;
    setDates(list => addDates(list, [pendingStart]));
    haptic.light();
  };
  const repeat = (option: 'w4' | 'b4') => {
    const base = dates.length ? dates[dates.length - 1] : pendingStart;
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
            {dates.length === 0 ? <Text style={ts.hint}>{t('noDates')}</Text> : (
              <View style={ts.list}>
                {dates.map((at, i) => {
                  const d = new Date(at);
                  return (
                    <View key={at} style={[ts.row, i > 0 && ts.rowBorder]} testID={`dates-item-${i}`}>
                      <Text style={[ts.rowTitle, ts.flex]}>
                        {`${formatDate(d, { weekday: 'short', day: '2-digit', month: '2-digit' })} · ${formatTime(d)}`}
                      </Text>
                      <TouchableOpacity onPress={() => setDates(list => list.filter(x => x !== at))} hitSlop={10}
                        accessibilityRole="button" accessibilityLabel={t('removeDate')}>
                        <Ionicons name="close" size={18} color={C.subtle} />
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
            )}
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
              <DateField style={ts.flex} label={t('dateLabel')} value={day} onChange={setDay} minimumDate={new Date(now)} />
              <DateField style={ts.flex} label={t('timeLabel')} value={time} onChange={setTime} mode="time" />
            </View>
            <View style={[ts.chips, { marginTop: 8 }]}>
              <TouchableOpacity style={[ts.chip, pendingStart !== null && ts.chipOn]} onPress={addPending} disabled={pendingStart === null}
                accessibilityRole="button" testID="dates-add">
                <Text style={[ts.chipTxt, pendingStart !== null && ts.chipTxtOn]}>{t('addDate')}</Text>
              </TouchableOpacity>
              {chip('w4', false, t('repeatWeekly'), () => repeat('w4'), 'dates-repeat-w4')}
              {chip('b4', false, t('repeatBiweekly'), () => repeat('b4'), 'dates-repeat-b4')}
            </View>

            <Text style={ts.label}>{t('duration')}</Text>
            <View style={ts.chips}>
              {DURATION_OPTIONS.map(o => chip(String(o), duration === o, t(`dur.${o ?? 'none'}`), () => setDuration(o)))}
            </View>

            <Text style={ts.label}>{t('meetingPoint')}</Text>
            <TextInput style={ts.input} value={meetingPoint} onChangeText={v => setMeetingPoint(v.slice(0, 120))} maxLength={120}
              placeholder={t('meetingPlaceholder')} placeholderTextColor={C.subtle} accessibilityLabel={t('meetingPoint')} />

            <Text style={ts.label}>{t('settings')}</Text>
            <View style={ts.switchRow}>
              <Text style={[ts.switchTxt, ts.flex]}>{t('signupToggle')}</Text>
              <Switch value={signup} onValueChange={setSignup} trackColor={{ true: C.accent }} accessibilityLabel={t('signupToggle')} testID="dates-signup" />
            </View>
            {!signup ? <Text style={ts.hint}>{t('signupToggleHint')}</Text> : (
              <>
                <Text style={[ts.hint, { marginTop: 6, marginBottom: 6 }]}>{t('seats')}</Text>
                <View style={ts.chips}>
                  {SEAT_STEPS.map(o => chip(String(o), seats === o, o === null ? t('seatsNone') : String(o), () => setSeats(o), `dates-seats-${o ?? 'none'}`))}
                </View>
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
            label={picked.length ? t('send', { groups: picked.length, people }) : t('sendNoGroup')} />
        </View>
      ) : null}
      {toast}
    </SafeAreaView>
  );
}
