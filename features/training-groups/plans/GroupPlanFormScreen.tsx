import { useEffect, useState } from 'react';
import { Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { DateField } from '@/components/ui/DateField';
import { useT, type TranslationKey } from '@/i18n';
import { C } from '@/constants/colors';
import { ContactScreenHeader } from '@/features/contacts/ContactScreenHeader';
import { contactStyles as cs } from '@/features/contacts/contactStyles';
import type { GroupErrorCode } from '@/features/tracking-exchange/groups/groupRpc';
import { groupErrorCode, groupErrorText, useGroupServices } from '../groupHub';
import { useLeaveGuard } from '../useLeaveGuard';
import { validatePlanInput } from './planLogic';
import { REPEAT_OPTIONS, repeatStarts, type RepeatOption } from './repeat';
import { useTrainerHub3T } from '@/features/trainer-hub/i18nStage3';
import { useTrainerWebT } from '@/features/trainer-hub/i18nWeb';
import { getPlanReminder, setPlanReminder } from '@/services/trainerHubService';
import { REMINDER_OPTIONS, reminderKey, type ReminderMinutes } from './reminder';
import { AddressInput } from '@/features/address-search/AddressInput';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

const EMPTY_PLAN_SNAPSHOT = JSON.stringify(['', null, '', '', 'none']);

/** Trainingstag anlegen oder ändern (nur Inhaber:in/Organisator:in; Server prüft). */
export default function GroupPlanFormScreen() {
  const { groupId: g, planId: p } = useLocalSearchParams<{ groupId: string; planId?: string }>();
  const groupId = typeof g === 'string' ? g : '';
  const planId = typeof p === 'string' ? p : null;
  const { t } = useT();
  const router = useRouter();
  const services = useGroupServices();
  const [title, setTitle] = useState('');
  const [date, setDate] = useState<Date | null>(null);
  const [time, setTime] = useState<Date | null>(null);
  const [meetingPoint, setMeetingPoint] = useState('');
  const [notes, setNotes] = useState('');
  const [repeat, setRepeat] = useState<RepeatOption>('none');
  const t3 = useTrainerHub3T();
  const tw = useTrainerWebT();
  const [reminder, setReminder] = useState<ReminderMinutes>(null);
  // Im Bearbeiten nur speichern, wenn sich der Vorlauf geändert hat.
  const [loadedReminder, setLoadedReminder] = useState<ReminderMinutes>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<TranslationKey | null>(null);
  const [error, setError] = useState<GroupErrorCode | null>(null);
  const [baseline, setBaseline] = useState<string | null>(null);

  useEffect(() => {
    const plans = services.plans;
    if (!plans || !planId) return;
    let alive = true;
    plans.get(planId).then(({ plan }) => {
      if (!alive) return;
      const at = new Date(plan.startsAtMs);
      setTitle(plan.title); setDate(at); setTime(at); setMeetingPoint(plan.meetingPoint ?? ''); setNotes(plan.notes ?? '');
      setBaseline(JSON.stringify([plan.title, at.getTime() - (at.getSeconds() * 1000 + at.getMilliseconds()), plan.meetingPoint ?? '', plan.notes ?? '', 'none']));
    }).catch(e => { if (alive) setError(groupErrorCode(e)); });
    getPlanReminder(planId).then(r => { if (alive && r) { setReminder(r.minutes); setLoadedReminder(r.minutes); } }).catch(() => {});
    return () => { alive = false; };
  }, [services.plans, planId]);

  const startsAtMs = (() => {
    if (!date) return null;
    const d = new Date(date);
    d.setHours(time ? time.getHours() : 8, time ? time.getMinutes() : 0, 0, 0);
    return d.getTime();
  })();

  // Vergleichsstand für «ungespeichert»: leeres Formular bzw. der geladene Trainingstag.
  const snapshot = JSON.stringify([title, startsAtMs, meetingPoint, notes, repeat]);
  const base = planId ? baseline : EMPTY_PLAN_SNAPSHOT;
  const { release } = useLeaveGuard(base !== null && (snapshot !== base || reminder !== loadedReminder));

  const save = async () => {
    const plans = services.plans;
    const issue = validatePlanInput({ title, startsAtMs, meetingPoint, notes });
    setProblem(issue);
    if (issue || !plans || startsAtMs == null) return;
    setBusy(true); setError(null);
    try {
      const input = { title, startsAtMs, meetingPoint, notes };
      const plan = planId ? await plans.update(planId, input) : await plans.create(groupId, input);
      const remindIds: string[] = [];
      if (planId ? reminder !== loadedReminder : reminder !== null) remindIds.push(plan.planId);
      // Wiederholen: weitere Termine als Entwürfe (nur beim Anlegen). Ein Fehler stoppt die Reihe,
      // der erste Termin bleibt bestehen.
      if (!planId && repeat !== 'none') {
        const starts = repeatStarts(startsAtMs, repeat).slice(1);
        let done = 1;
        for (const at of starts) {
          try {
            const extra = await plans.create(groupId, { ...input, startsAtMs: at });
            if (reminder !== null) remindIds.push(extra.planId);
            done++;
          } catch { break; }
        }
        if (done < starts.length + 1) Alert.alert(t3('repeatPartial', { done, total: starts.length + 1 }));
      }
      // Die Erinnerung ist ein eigener Aufruf; scheitert er, bleibt der Trainingstag gespeichert.
      if (remindIds.length) {
        const results = await Promise.all(remindIds.map(id => setPlanReminder(id, reminder).catch(() => false)));
        if (results.some(ok => !ok)) Alert.alert(tw('reminderFailed'));
      }
      release();
      router.replace({ pathname: '/groups/plan/[id]', params: { id: plan.planId, groupId: plan.groupId } } as never);
    } catch (e) { setError(groupErrorCode(e)); }
    finally { setBusy(false); }
  };
  const errorKey = groupErrorText(error);

  return (
    <View style={cs.root}>
      <SafeAreaView edges={STACK_SCREEN_EDGES} style={cs.flex}>
        <ContactScreenHeader title={t(planId ? 'plans.edit' : 'plans.create')} />
        <ScrollView contentContainerStyle={cs.scroll} keyboardShouldPersistTaps="handled">
          <Text style={cs.hint}>{t('plans.title')}</Text>
          <TextInput style={cs.input} value={title} onChangeText={setTitle} maxLength={80} accessibilityLabel={t('plans.title')}
            placeholder={t('plans.titlePlaceholder')} placeholderTextColor={C.trackTextMut} />
          <DateField label={t('plans.date')} quick="future" value={date} onChange={setDate} minimumDate={planId ? undefined : new Date()} />
          <DateField label={t('plans.time')} value={time} onChange={setTime} mode="time" />
          <Text style={cs.hint}>{t('plans.meetingPoint')}</Text>
          <AddressInput style={cs.input} value={meetingPoint} onChangeText={setMeetingPoint} maxLength={120} accessibilityLabel={t('plans.meetingPoint')}
            placeholder={t('plans.meetingPlaceholder')} placeholderTextColor={C.trackTextMut} testID="plan-meeting-point" />
          <Text style={cs.hint}>{t('plans.notes')}</Text>
          <TextInput style={[cs.input, { minHeight: 90, textAlignVertical: 'top', paddingTop: 12 }]} value={notes} onChangeText={setNotes}
            maxLength={1000} multiline accessibilityLabel={t('plans.notes')} placeholderTextColor={C.trackTextMut} />
          {!planId ? (
            <>
              <Text style={cs.hint}>{t3('repeatLabel')}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {REPEAT_OPTIONS.map(o => (
                  <TouchableOpacity key={o} onPress={() => setRepeat(o)} testID={`plan-repeat-${o}`}
                    accessibilityRole="radio" accessibilityState={{ selected: repeat === o }}
                    style={{ minHeight: 40, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, justifyContent: 'center',
                      borderColor: repeat === o ? C.accent : C.border, backgroundColor: C.card }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: repeat === o ? C.accent : C.muted }}>{t3(`repeat.${o}`)}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {repeat !== 'none' ? <Text style={cs.hint}>{t3('repeatHint')}</Text> : null}
            </>
          ) : null}
          <Text style={cs.hint}>{tw('reminderLabel')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {REMINDER_OPTIONS.map(o => (
              <TouchableOpacity key={String(o)} onPress={() => setReminder(o)} testID={`plan-reminder-${o ?? 'none'}`}
                accessibilityRole="radio" accessibilityState={{ selected: reminder === o }}
                style={{ minHeight: 40, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, justifyContent: 'center',
                  borderColor: reminder === o ? C.accent : C.border, backgroundColor: C.card }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: reminder === o ? C.accent : C.muted }}>{tw(reminderKey(o))}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {reminder !== null ? <Text style={cs.hint}>{tw('reminderHint')}</Text> : null}
          <Text style={cs.hint}>{t('plans.meetingPrivacy')}</Text>
          {problem ? <Text style={[cs.body, { color: C.trackDanger }]} accessibilityRole="alert">{t(problem)}</Text> : null}
          {errorKey ? <Text style={[cs.body, { color: C.trackDanger }]} accessibilityRole="alert">{t(errorKey)}</Text> : null}
          <View style={cs.actions}>
            <AnyvoButton style={cs.flex} label={t('groups.cancel')} variant="ghost" onPress={() => router.back()} />
            <AnyvoButton style={cs.flex} label={t('plans.save')} loading={busy} disabled={busy} onPress={() => void save()} />
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}
