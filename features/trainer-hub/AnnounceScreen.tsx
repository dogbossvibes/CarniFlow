import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { useToast } from '@/components/ui/Toast';
import { useSession } from '@/hooks/useSession';
import { haptic } from '@/lib/haptics';
import { getMyClientConnections } from '@/services/connectionService';
import { announceToGroups, announceToSingles, createGroupPoll, listTrainerHubGroups } from '@/services/trainerHubService';
import {
  ANNOUNCE_TITLE_MAX, GROUP_CHAT_MAX, POLL_OPTION_MAX, POLL_OPTIONS_MAX, POLL_OPTIONS_MIN, POLL_QUESTION_MAX,
} from '@/features/community/groupChatModel';
import { useTrainerHubT } from './i18n';
import { useTrainerHub3T } from './i18nStage3';
import {
  cleanPollOptions, PIN_OPTIONS, pinUntil, roleLabel, singlesOutsideGroups, summarizeRecipients, type HubGroup, type PinOption,
} from './model';
import { KEYBOARD_AVOIDING_BEHAVIOR } from '@/lib/safeAreaEdges';

interface Client { connectionId: string; userId: string; name: string }

/**
 * Mitteilung an eine oder mehrere Gruppen und/oder einzelne Kund:innen
 * (Mockup trainerhub/mockup-1-gruppen-ansprechen.png). Gruppen: hervorgehobene
 * Nachricht im bestehenden Gruppenchat. Einzelne: normale 1:1-Nachricht.
 */
export function AnnounceScreen({ preselectGroupId, initialMode = 'announce' }: { preselectGroupId?: string; initialMode?: 'announce' | 'poll' }) {
  const router = useRouter();
  const t = useTrainerHubT();
  const t3 = useTrainerHub3T();
  const [mode, setMode] = useState<'announce' | 'poll'>(initialMode);
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [anonymous, setAnonymous] = useState(true);
  const [ends, setEnds] = useState<PinOption>('3d');
  const { showToast, toast } = useToast();
  const { session } = useSession();
  const meId = session?.user.id ?? null;
  const [step, setStep] = useState<'recipients' | 'write'>('recipients');
  const [tab, setTab] = useState<'groups' | 'people'>('groups');
  const [groups, setGroups] = useState<HubGroup[] | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [pickedGroups, setPickedGroups] = useState<string[]>(preselectGroupId ? [preselectGroupId] : []);
  const [pickedPeople, setPickedPeople] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [pin, setPin] = useState<PinOption>('3d');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let alive = true;
    void listTrainerHubGroups().then(({ groups: list, error }) => {
      if (!alive) return;
      if (error) setLoadFailed(true);
      setGroups(list.filter(g => g.open && g.canAnnounce));
    });
    if (meId) {
      getMyClientConnections(meId).then(conns => {
        if (!alive) return;
        setClients(conns.filter(c => c.status === 'accepted')
          .map(c => ({ connectionId: c.id, userId: c.counterpartId, name: c.counterpartName ?? '—' })));
      }).catch(() => undefined);
    }
    return () => { alive = false; };
  }, [meId]);

  const chosenGroups = useMemo(() => (groups ?? []).filter(g => pickedGroups.includes(g.groupId)), [groups, pickedGroups]);
  const summary = useMemo(() => summarizeRecipients(chosenGroups, pickedPeople), [chosenGroups, pickedPeople]);
  const hasRecipients = chosenGroups.length > 0 || pickedPeople.length > 0;
  const pollOptions = useMemo(() => cleanPollOptions(options), [options]);
  const canSend = mode === 'poll'
    ? chosenGroups.length > 0 && question.trim().length > 0 && pollOptions.length >= POLL_OPTIONS_MIN && !sending
    : hasRecipients && title.trim().length > 0 && body.trim().length > 0 && !sending;

  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter(x => x !== id) : [...list, id]);

  const close = () => setTimeout(() => { if (router.canGoBack()) router.back(); else router.replace('/trainer-hub'); }, 900);

  const sendPoll = async () => {
    if (!canSend) return;
    setSending(true);
    const { result, error } = await createGroupPoll({
      groupIds: chosenGroups.map(g => g.groupId), question, options: pollOptions, anonymous, closesAt: pinUntil(ends),
    });
    setSending(false);
    if (error) {
      haptic.error();
      showToast(error === 'invalid' ? t3('pollErrInvalid') : error === 'rate_limited' ? t('errRate')
        : error === 'no_access' ? t('errNoAccess') : t('errFailed'));
      return;
    }
    haptic.success();
    showToast((result?.skipped.length ?? 0) > 0 ? t('sentPartial', { count: result?.skipped.length ?? 0 }) : t3('pollSent'));
    close();
  };

  const send = async () => {
    if (mode === 'poll') { await sendPoll(); return; }
    if (!canSend || !meId) return;
    setSending(true);
    let skipped = 0;
    if (chosenGroups.length > 0) {
      const { result, error } = await announceToGroups({
        groupIds: chosenGroups.map(g => g.groupId), title, body, pinnedUntil: pinUntil(pin),
      });
      if (error) {
        setSending(false);
        haptic.error();
        showToast(error === 'invalid' ? t('errInvalid') : error === 'rate_limited' ? t('errRate')
          : error === 'no_access' ? t('errNoAccess') : t('errFailed'));
        return;
      }
      skipped = result?.skipped.length ?? 0;
    }
    const singles = singlesOutsideGroups(chosenGroups, pickedPeople);
    const targets = clients.filter(c => singles.includes(c.userId)).map(c => ({ connectionId: c.connectionId, userId: c.userId }));
    const senderName = (session?.user.user_metadata?.full_name as string | undefined) ?? '';
    const direct = targets.length > 0
      ? await announceToSingles({ targets, meId, senderName, title, body })
      : { sent: 0, failed: 0 };
    setSending(false);
    haptic.success();
    const msg = direct.failed > 0 ? t('sentSinglesFailed', { count: direct.failed })
      : skipped > 0 ? t('sentPartial', { count: skipped }) : t('sent');
    showToast(msg);
    close();
  };

  const header = (
    <View style={s.header}>
      <TouchableOpacity style={s.iconBtn} hitSlop={8} accessibilityRole="button"
        accessibilityLabel={t('back')}
        onPress={() => { if (step === 'write') setStep('recipients'); else if (router.canGoBack()) router.back(); else router.replace('/trainer-hub'); }}>
        <Ionicons name={step === 'write' ? 'chevron-back' : 'close'} size={22} color={C.white} />
      </TouchableOpacity>
      <View style={s.headerText}>
        <Text style={s.headerTitle} accessibilityRole="header">{step === 'recipients' ? t('stepRecipients') : t('stepWrite')}</Text>
        <Text style={s.headerSub}>{mode === 'poll' ? t3('modePoll') : t('announceTitle')}</Text>
      </View>
      <View style={s.iconBtnGhost} />
    </View>
  );

  const summaryBox = hasRecipients ? (
    <View style={s.summary} accessibilityLiveRegion="polite">
      <Text style={s.summaryMain}>{t('summary', { people: summary.people })}
        <Text style={s.summarySub}>{`  ·  ${t('summaryDetail', { groups: summary.groups, singles: summary.singles })}`}</Text>
      </Text>
      {summary.duplicates > 0 ? <Text style={s.summarySub}>{t('summaryDup', { count: summary.duplicates })}</Text> : null}
    </View>
  ) : null;

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      {header}
      <KeyboardAvoidingView style={s.flex} behavior={KEYBOARD_AVOIDING_BEHAVIOR}>
        {step === 'recipients' ? (
          <>
            <View style={s.seg} accessibilityRole="tablist">
              {(['groups', 'people'] as const).map(k => (
                <TouchableOpacity key={k} style={[s.segItem, tab === k && s.segOn]} onPress={() => setTab(k)}
                  accessibilityRole="tab" accessibilityState={{ selected: tab === k }}>
                  <Text style={[s.segTxt, tab === k && s.segTxtOn]}>{k === 'groups' ? t('tabGroups') : t('tabPeople')}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <ScrollView contentContainerStyle={s.content}>
              {groups === null ? <ActivityIndicator color={C.accent} style={{ marginTop: 30 }} /> : tab === 'groups' ? (
                groups.length === 0 ? <Text style={s.empty}>{loadFailed ? t('groupsLoadFailed') : t('noAnnounceGroups')}</Text> : (
                  <View style={s.list}>
                    {groups.map((g, i) => {
                      const on = pickedGroups.includes(g.groupId);
                      return (
                        <TouchableOpacity key={g.groupId} style={[s.row, i > 0 && s.rowBorder]} onPress={() => setPickedGroups(p => toggle(p, g.groupId))}
                          accessibilityRole="checkbox" accessibilityState={{ checked: on }} testID={`announce-group-${g.groupId}`}>
                          <View style={[s.chk, on && s.chkOn]}>{on ? <Ionicons name="checkmark" size={15} color={C.accentText} /> : null}</View>
                          <View style={s.rowText}>
                            <Text style={s.rowTitle} numberOfLines={1}>{g.title}</Text>
                            <Text style={s.rowSub}>{`${t('groupPeople', { count: g.memberCount })} · ${roleLabel(g, t)}`}</Text>
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )
              ) : clients.length === 0 ? <Text style={s.empty}>{t('noClients')}</Text> : (
                <View style={s.list}>
                  {clients.map((c, i) => {
                    const on = pickedPeople.includes(c.userId);
                    return (
                      <TouchableOpacity key={c.connectionId} style={[s.row, i > 0 && s.rowBorder]} onPress={() => setPickedPeople(p => toggle(p, c.userId))}
                        accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                        <View style={[s.chk, on && s.chkOn]}>{on ? <Ionicons name="checkmark" size={15} color={C.accentText} /> : null}</View>
                        <View style={s.avatar}><Text style={s.avatarTxt}>{c.name.slice(0, 1).toUpperCase()}</Text></View>
                        <View style={s.rowText}><Text style={s.rowTitle} numberOfLines={1}>{c.name}</Text></View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </ScrollView>
            <View style={s.footer}>
              {summaryBox}
              <AnyvoButton label={t('next')} onPress={() => setStep('write')} disabled={!hasRecipients} />
            </View>
          </>
        ) : (
          <>
            <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
              <View style={[s.seg, s.segInline]} accessibilityRole="tablist">
                {(['announce', 'poll'] as const).map(k => (
                  <TouchableOpacity key={k} style={[s.segItem, mode === k && s.segOn]} onPress={() => setMode(k)}
                    accessibilityRole="tab" accessibilityState={{ selected: mode === k }} testID={`announce-mode-${k}`}>
                    <Text style={[s.segTxt, mode === k && s.segTxtOn]}>{k === 'announce' ? t3('modeAnnounce') : t3('modePoll')}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {mode === 'poll' ? (
                <>
                  <Text style={s.label}>{t3('pollQuestion')}</Text>
                  <TextInput style={s.input} value={question} onChangeText={v => setQuestion(v.slice(0, POLL_QUESTION_MAX))}
                    placeholder={t3('pollQuestionPlaceholder')} placeholderTextColor={C.subtle} maxLength={POLL_QUESTION_MAX}
                    accessibilityLabel={t3('pollQuestion')} testID="poll-question" />
                  <Text style={s.label}>{t3('pollOptions')}</Text>
                  <View style={s.opts}>
                    {options.map((o, i) => (
                      <View key={i} style={s.optRow}>
                        <TextInput style={[s.input, s.flex]} value={o} maxLength={POLL_OPTION_MAX}
                          onChangeText={v => setOptions(p => p.map((x, j) => (j === i ? v.slice(0, POLL_OPTION_MAX) : x)))}
                          placeholder={t3('pollOptionPlaceholder', { nr: i + 1 })} placeholderTextColor={C.subtle}
                          accessibilityLabel={t3('pollOptionPlaceholder', { nr: i + 1 })} testID={`poll-option-${i}`} />
                        {options.length > POLL_OPTIONS_MIN ? (
                          <TouchableOpacity style={s.optDel} onPress={() => setOptions(p => p.filter((_, j) => j !== i))} hitSlop={6}
                            accessibilityRole="button" accessibilityLabel={t3('pollRemoveOption')}>
                            <Ionicons name="close" size={18} color={C.muted} />
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    ))}
                    {options.length < POLL_OPTIONS_MAX ? (
                      <TouchableOpacity style={s.optAdd} onPress={() => setOptions(p => [...p, ''])} accessibilityRole="button" testID="poll-add-option">
                        <Ionicons name="add" size={18} color={C.accent} />
                        <Text style={s.optAddTxt}>{t3('pollAddOption')}</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  <Text style={s.label}>{t3('pollEnds')}</Text>
                  <View style={s.pins}>
                    {PIN_OPTIONS.map(o => (
                      <TouchableOpacity key={o} style={[s.pin, ends === o && s.pinOn]} onPress={() => setEnds(o)}
                        accessibilityRole="radio" accessibilityState={{ selected: ends === o }}>
                        <Text style={[s.pinTxt, ends === o && s.pinTxtOn]}>{t3(`ends.${o}`)}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <View style={s.switchRow}>
                    <View style={s.flex}>
                      <Text style={s.switchTxt}>{t3('pollAnonymous')}</Text>
                      <Text style={s.hintSmall}>{t3('pollAnonymousHint')}</Text>
                    </View>
                    <Switch value={anonymous} onValueChange={setAnonymous} trackColor={{ true: C.accent }} accessibilityLabel={t3('pollAnonymous')} />
                  </View>
                  {pickedPeople.length > 0 ? <Text style={s.hint}>{t3('pollGroupsOnly')}</Text> : null}
                  {chosenGroups.length === 0 ? <Text style={s.hint}>{t3('pollNeedGroup')}</Text> : null}
                  <Text style={s.hint}>{t3('quietHint')}</Text>
                </>
              ) : (<>
              <Text style={s.label}>{t('titleLabel')}</Text>
              <TextInput style={s.input} value={title} onChangeText={v => setTitle(v.slice(0, ANNOUNCE_TITLE_MAX))}
                placeholder={t('titlePlaceholder')} placeholderTextColor={C.subtle} maxLength={ANNOUNCE_TITLE_MAX}
                accessibilityLabel={t('titleLabel')} testID="announce-title" />
              <Text style={s.label}>{t('bodyLabel')}</Text>
              <TextInput style={[s.input, s.inputBody]} value={body} onChangeText={v => setBody(v.slice(0, GROUP_CHAT_MAX))}
                placeholder={t('bodyPlaceholder')} placeholderTextColor={C.subtle} multiline maxLength={GROUP_CHAT_MAX}
                accessibilityLabel={t('bodyLabel')} testID="announce-body" />
              {chosenGroups.length > 0 ? (
                <>
                  <Text style={s.label}>{t('pinLabel')}</Text>
                  <View style={s.pins}>
                    {PIN_OPTIONS.map(o => (
                      <TouchableOpacity key={o} style={[s.pin, pin === o && s.pinOn]} onPress={() => setPin(o)}
                        accessibilityRole="radio" accessibilityState={{ selected: pin === o }}>
                        <Text style={[s.pinTxt, pin === o && s.pinTxtOn]}>{t(`pin.${o}`)}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </>
              ) : null}
              <Text style={s.hint}>{t('privacyHint')}</Text>
              <Text style={s.hint}>{t3('quietHint')}</Text>
              </>)}
            </ScrollView>
            <View style={s.footer}>
              {summaryBox}
              <AnyvoButton label={sending ? t('sending') : mode === 'poll' ? t3('pollSend') : t('send')}
                icon={mode === 'poll' ? 'stats-chart-outline' : 'megaphone-outline'} onPress={() => { void send(); }}
                disabled={!canSend} loading={sending} />
            </View>
          </>
        )}
      </KeyboardAvoidingView>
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
  headerText: { flex: 1, alignItems: 'center' },
  headerTitle: { fontSize: 17, color: C.white, fontWeight: '900' },
  headerSub: { fontSize: 12, color: C.textMuted, marginTop: 2 },
  seg: { flexDirection: 'row', marginHorizontal: 16, backgroundColor: C.cardAlt, borderRadius: 12, padding: 3, marginBottom: 6 },
  segItem: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  segOn: { backgroundColor: C.accent },
  segTxt: { fontSize: 13, color: C.muted, fontWeight: '700' },
  segTxtOn: { color: C.accentText },
  content: { padding: 16, paddingBottom: 24 },
  empty: { color: C.textMuted, fontSize: 14, textAlign: 'center', marginTop: 30, lineHeight: 20 },
  list: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, paddingHorizontal: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 10 },
  rowBorder: { borderTopWidth: 1, borderTopColor: C.border },
  chk: { width: 24, height: 24, borderRadius: 8, borderWidth: 2, borderColor: C.borderLight, alignItems: 'center', justifyContent: 'center' },
  chkOn: { backgroundColor: C.accent, borderColor: C.accent },
  avatar: { width: 32, height: 32, borderRadius: 10, backgroundColor: C.cardAlt, alignItems: 'center', justifyContent: 'center' },
  avatarTxt: { color: C.white, fontWeight: '900' },
  rowText: { flex: 1 },
  rowTitle: { fontSize: 15, color: C.white, fontWeight: '700' },
  rowSub: { fontSize: 12, color: C.textMuted, marginTop: 2 },
  footer: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, gap: 8, borderTopWidth: 1, borderTopColor: C.border },
  summary: { backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.border, padding: 10, gap: 3 },
  summaryMain: { fontSize: 13, color: C.white, fontWeight: '800' },
  summarySub: { fontSize: 12, color: C.textMuted, fontWeight: '500' },
  label: { fontSize: 11, color: C.muted, fontWeight: '800', letterSpacing: 1.2, marginTop: 14, marginBottom: 6, textTransform: 'uppercase' },
  input: { backgroundColor: C.input, borderRadius: 14, borderWidth: 1, borderColor: C.border, paddingHorizontal: 14, paddingVertical: 12, color: C.white, fontSize: 15 },
  inputBody: { minHeight: 120, textAlignVertical: 'top' },
  pins: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pin: { minHeight: 40, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, justifyContent: 'center' },
  pinOn: { borderColor: C.accent, backgroundColor: C.cardAlt },
  pinTxt: { fontSize: 13, color: C.muted, fontWeight: '700' },
  pinTxtOn: { color: C.accent },
  hint: { fontSize: 12, color: C.textMuted, lineHeight: 18, marginTop: 16 },
  hintSmall: { fontSize: 12, color: C.textMuted, lineHeight: 17, marginTop: 2 },
  segInline: { marginHorizontal: 0, marginBottom: 4 },
  opts: { gap: 8 },
  optRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  optDel: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  optAdd: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 4 },
  optAddTxt: { fontSize: 14, color: C.accent, fontWeight: '700' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16, minHeight: 44 },
  switchTxt: { fontSize: 14, color: C.white, fontWeight: '700' },
});
