import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { useToast } from '@/components/ui/Toast';
import { haptic } from '@/lib/haptics';
import { formatDate } from '@/i18n/format';
import { cancelTrainings, listTrainerHubGroups, listUpcomingTrainings } from '@/services/trainerHubService';
import { useTrainerHub3T } from './i18nStage3';
import { CANCEL_REASON_ICON, CANCEL_REASONS, type CancelReason, type HubGroup, type UpcomingTraining } from './model';

const BODY_MAX = 1500;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Alle Personen der Gruppen der gewählten Trainings, doppelte einmal. */
export function cancelRecipients(trainings: readonly UpcomingTraining[], picked: readonly string[], groups: readonly HubGroup[]): number {
  const groupIds = new Set(trainings.filter(x => picked.includes(x.planId)).map(x => x.groupId));
  return new Set(groups.filter(g => groupIds.has(g.groupId)).flatMap(g => g.memberIds)).size;
}

/**
 * «Training fällt aus» (Mockup trainerhub/mockup-3-weitere-ideen.png): kommende
 * Trainingstage in eigenen Gruppen absagen, jede Gruppe bekommt eine Mitteilung.
 * Optional danach gleich eine Terminumfrage für den Nachholtermin.
 */
export function CancelTrainingScreen({ now: nowProp }: { now?: number }) {
  const [now] = useState(() => nowProp ?? Date.now());
  const router = useRouter();
  const t = useTrainerHub3T();
  const { showToast, toast } = useToast();
  const [trainings, setTrainings] = useState<UpcomingTraining[] | null>(null);
  const [groups, setGroups] = useState<HubGroup[]>([]);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [reason, setReason] = useState<CancelReason>('weather');
  const [body, setBody] = useState<string>(() => t('msg.weather'));
  const [followUp, setFollowUp] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void Promise.all([listUpcomingTrainings(), listTrainerHubGroups()]).then(([up, hub]) => {
      if (!alive) return;
      setFailed(up.error);
      setTrainings(up.trainings);
      setGroups(hub.groups);
      // Was heute bzw. in den nächsten 24 Stunden stattfindet, ist vorgewählt.
      setPicked(up.trainings.filter(x => Date.parse(x.startsAt) - now < DAY_MS).map(x => x.planId));
    });
    return () => { alive = false; };
  }, [now]);

  const people = useMemo(() => cancelRecipients(trainings ?? [], picked, groups), [trainings, picked, groups]);
  const canSend = picked.length > 0 && body.trim().length > 0 && !busy;

  const pickReason = (r: CancelReason) => {
    // Vorlage nur ersetzen, solange der Text nicht selbst geändert wurde.
    if (body.trim() === '' || CANCEL_REASONS.some(x => t(`msg.${x}`) === body)) setBody(t(`msg.${r}`));
    setReason(r);
  };

  const back = () => { if (router.canGoBack()) router.back(); else router.replace('/trainer-hub'); };

  const run = async () => {
    const chosen = (trainings ?? []).filter(x => picked.includes(x.planId));
    setBusy(true);
    const res = await cancelTrainings({ planIds: picked, title: `${CANCEL_REASON_ICON[reason]} ${t('cancelTitle')}`, body });
    setBusy(false);
    if (res.error) {
      haptic.error();
      showToast(res.error === 'invalid' ? t('errInvalid') : res.error === 'no_access' ? t('errNoAccess') : t('errFailed'));
      return;
    }
    haptic.success();
    showToast(t('done', { count: res.cancelled }));
    if (followUp) {
      const groupIds = res.groupIds.length ? res.groupIds : [...new Set(chosen.map(x => x.groupId))];
      const titel = t('makeupTitle', { title: chosen[0]?.title ?? '' }).slice(0, 80);
      setTimeout(() => router.replace({ pathname: '/umfrage', params: { groupIds: groupIds.join(','), titel } } as never), 700);
    } else {
      setTimeout(back, 900);
    }
  };

  const confirm = () => {
    if (!canSend) return;
    Alert.alert(t('confirmTitle'), t('confirmBody'), [
      { text: t('cancel'), style: 'cancel' },
      { text: t('confirmOk'), style: 'destructive', onPress: () => { void run(); } },
    ]);
  };

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <View style={s.header}>
        <TouchableOpacity style={s.iconBtn} onPress={back} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('cancel')}>
          <Ionicons name="close" size={22} color={C.white} />
        </TouchableOpacity>
        <Text style={s.headerTitle} accessibilityRole="header">{t('cancelTitle')}</Text>
        <View style={s.iconBtnGhost} />
      </View>

      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Text style={s.label}>{t('whichTrainings')}</Text>
        {trainings === null ? <ActivityIndicator color={C.accent} style={{ marginVertical: 20 }} /> : null}
        {trainings !== null && trainings.length === 0 ? <Text style={s.empty}>{failed ? t('loadFailed') : t('noTrainings')}</Text> : null}
        {trainings && trainings.length > 0 ? (
          <View style={s.list}>
            {trainings.map((x, i) => {
              const on = picked.includes(x.planId);
              const when = formatDate(new Date(x.startsAt), { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
              return (
                <TouchableOpacity key={x.planId} style={[s.row, i > 0 && s.rowBorder]}
                  onPress={() => setPicked(p => (p.includes(x.planId) ? p.filter(id => id !== x.planId) : [...p, x.planId]))}
                  accessibilityRole="checkbox" accessibilityState={{ checked: on }} testID={`cancel-plan-${x.planId}`}>
                  <View style={[s.chk, on && s.chkOn]}>{on ? <Ionicons name="checkmark" size={15} color={C.accentText} /> : null}</View>
                  <View style={s.flex}>
                    <Text style={s.rowTitle} numberOfLines={1}>{x.title}</Text>
                    <Text style={s.rowSub} numberOfLines={1}>{`${x.groupTitle} · ${when}${x.yesCount ? ` · ${t('yesCount', { count: x.yesCount })}` : ''}`}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        ) : null}

        <Text style={s.label}>{t('reason')}</Text>
        <View style={s.chips}>
          {CANCEL_REASONS.map(r => (
            <TouchableOpacity key={r} style={[s.chip, reason === r && s.chipOn]} onPress={() => pickReason(r)}
              accessibilityRole="radio" accessibilityState={{ selected: reason === r }} testID={`cancel-reason-${r}`}>
              <Text style={[s.chipTxt, reason === r && s.chipTxtOn]}>{`${CANCEL_REASON_ICON[r]} ${t(`reason.${r}`)}`}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={s.label}>{t('message')}</Text>
        <TextInput style={s.input} value={body} onChangeText={v => setBody(v.slice(0, BODY_MAX))} multiline maxLength={BODY_MAX}
          placeholderTextColor={C.subtle} accessibilityLabel={t('message')} testID="cancel-body" />

        <View style={s.switchRow}>
          <Text style={[s.switchTxt, s.flex]}>{t('followUp')}</Text>
          <Switch value={followUp} onValueChange={setFollowUp} trackColor={{ true: C.accent }} accessibilityLabel={t('followUp')} />
        </View>
      </ScrollView>

      <View style={s.footer}>
        {picked.length > 0 ? <Text style={s.hint} accessibilityLiveRegion="polite">{t('people', { count: people })}</Text> : null}
        <AnyvoButton label={t('cancelBtn', { count: picked.length })} variant="danger" onPress={confirm} disabled={!canSend} loading={busy} />
      </View>
      {toast}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12 },
  iconBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  iconBtnGhost: { width: 44, height: 44 },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 17, color: C.white, fontWeight: '900' },
  content: { padding: 16, paddingBottom: 24 },
  label: { fontSize: 11, color: C.muted, fontWeight: '800', letterSpacing: 1.2, marginTop: 14, marginBottom: 6, textTransform: 'uppercase' },
  empty: { color: C.textMuted, fontSize: 14, lineHeight: 20 },
  list: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, paddingHorizontal: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 10 },
  rowBorder: { borderTopWidth: 1, borderTopColor: C.border },
  chk: { width: 24, height: 24, borderRadius: 8, borderWidth: 2, borderColor: C.borderLight, alignItems: 'center', justifyContent: 'center' },
  chkOn: { backgroundColor: C.accent, borderColor: C.accent },
  rowTitle: { fontSize: 15, color: C.white, fontWeight: '700' },
  rowSub: { fontSize: 12, color: C.textMuted, marginTop: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, justifyContent: 'center' },
  chipOn: { borderColor: C.accent, backgroundColor: C.cardAlt },
  chipTxt: { fontSize: 13, color: C.muted, fontWeight: '700' },
  chipTxtOn: { color: C.accent },
  input: { minHeight: 110, backgroundColor: C.input, borderRadius: 14, borderWidth: 1, borderColor: C.border, paddingHorizontal: 14, paddingVertical: 12, color: C.white, fontSize: 15, textAlignVertical: 'top' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16, minHeight: 44 },
  switchTxt: { fontSize: 14, color: C.white, fontWeight: '700' },
  footer: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, gap: 8, borderTopWidth: 1, borderTopColor: C.border },
  hint: { fontSize: 12, color: C.textMuted, lineHeight: 18 },
});
