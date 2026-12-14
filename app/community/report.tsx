import { useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import { ContactScreenHeader } from '@/features/contacts/ContactScreenHeader';
import { contactStyles as cs } from '@/features/contacts/contactStyles';
import { useCommunityT } from '@/features/community/i18n';
import { REPORT_NOTE_MAX, REPORT_REASONS, type ReportReason } from '@/features/community/model';
import { submitReport } from '@/services/communityService';
import { reportGroupChatMessage } from '@/services/groupChatService';
import { reportShare } from '@/services/communityShareService';
import { reportProfilePhoto } from '@/services/profilePhotoService';
import { useShareT } from '@/features/community/shareI18n';
import { haptic } from '@/lib/haptics';
import { KEYBOARD_AVOIDING_BEHAVIOR, STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

// Meldung an das ANYVO-Team: eine Nachricht (messageId), ein geteilter Erfolg
// (shareId) oder eine Person.
// Der Server prüft, ob gemeldet werden darf, und hält den Zusammenhang fest.
export default function CommunityReportScreen() {
  const { userId, name, messageId, groupMessageId, shareId, excerpt, hasPhoto } = useLocalSearchParams<{
    userId: string; name?: string; messageId?: string; groupMessageId?: string; shareId?: string; excerpt?: string; hasPhoto?: string;
  }>();
  const router = useRouter();
  const t = useCommunityT();
  const tShare = useShareT();
  // 'profile_photo': eigener Weg, hält das aktuelle Profilbild als Beleg fest.
  const [reason, setReason] = useState<ReportReason | 'profile_photo' | null>(null);
  const [note, setNote] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const displayName = name?.trim() || t('someone');
  const isMessage = Boolean(messageId || groupMessageId || shareId);
  const canReportPhoto = !isMessage && Boolean(userId) && hasPhoto === '1';
  const reasons: (ReportReason | 'profile_photo')[] = canReportPhoto ? ['profile_photo', ...REPORT_REASONS] : [...REPORT_REASONS];

  const send = async () => {
    if ((!userId && !groupMessageId && !shareId) || busy) return;
    if (!reason) { Alert.alert(t('chooseReason')); return; }
    setBusy(true);
    const result = reason === 'profile_photo'
      ? await reportProfilePhoto({ userId, note, alsoBlock })
      : shareId
      ? await reportShare({ shareId, reason, note, alsoBlock })
      : groupMessageId
      ? await reportGroupChatMessage({ messageId: groupMessageId, reason, note, alsoBlock })
      : await submitReport({ reportedUserId: userId, reason, note, messageId: messageId || null, alsoBlock });
    if (!alive.current) return;
    setBusy(false);
    if (result === 'ok') {
      haptic.success();
      Alert.alert(alsoBlock ? t('reportDoneBlocked', { name: displayName }) : t('reportDone'), undefined,
        [{ text: 'OK', onPress: () => router.back() }]);
      return;
    }
    haptic.error();
    Alert.alert(result === 'rate_limited' ? t('reportRateLimited')
      : result === 'not_allowed' || result === 'invalid' ? t('reportNotAllowed') : t('reportFailed'));
  };

  return (
    <View style={cs.root}>
      <SafeAreaView edges={STACK_SCREEN_EDGES} style={cs.flex}>
        <ContactScreenHeader title={shareId ? tShare('reportShareTitle') : isMessage ? t('reportTitleMessage') : t('reportTitlePerson')} subtitle={t('reportSubtitle')} />
        <KeyboardAvoidingView style={cs.flex} behavior={KEYBOARD_AVOIDING_BEHAVIOR}>
          <ScrollView contentContainerStyle={cs.scroll} keyboardShouldPersistTaps="handled">
            {isMessage && excerpt ? (
              <AnyvoCard><Text style={cs.body}>«{excerpt}»</Text></AnyvoCard>
            ) : null}
            <AnyvoCard>
              <Text style={cs.section}>{t('reportQuestion')}</Text>
              <View style={s.reasons} accessibilityRole="radiogroup">
                {reasons.map(r => {
                  const on = reason === r;
                  return (
                    <Pressable key={r} onPress={() => setReason(r)} style={[s.reason, on && s.reasonOn]}
                      accessibilityRole="radio" accessibilityState={{ checked: on }} testID={`report-reason-${r}`}>
                      <View style={[s.dot, on && s.dotOn]}>{on ? <View style={s.dotInner} /> : null}</View>
                      <Text style={s.reasonTxt}>{r === 'profile_photo' ? t('reasonProfilePhoto') : t(`reason.${r}`)}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <TextInput style={s.note} value={note} onChangeText={v => setNote(v.slice(0, REPORT_NOTE_MAX))}
                placeholder={t('notePlaceholder')} placeholderTextColor={C.trackTextMut} multiline
                maxLength={REPORT_NOTE_MAX} accessibilityLabel={t('notePlaceholder')} />
              <Pressable style={s.check} onPress={() => setAlsoBlock(v => !v)}
                accessibilityRole="checkbox" accessibilityState={{ checked: alsoBlock }} testID="report-also-block">
                <View style={[s.box, alsoBlock && s.boxOn]}>
                  {alsoBlock ? <Ionicons name="checkmark" size={14} color={C.accentText} /> : null}
                </View>
                <Text style={s.checkTxt}>{t('alsoBlock', { name: displayName })}</Text>
              </Pressable>
            </AnyvoCard>
            <AnyvoButton label={busy ? t('sending') : t('send')} variant="danger" loading={busy} onPress={() => { void send(); }} />
            <Text style={cs.hint}>{shareId ? tShare('reportShareInfo', { name: displayName }) : reason === 'profile_photo' ? t('reportInfoPhoto', { name: displayName }) : isMessage ? t('reportInfoMessage', { name: displayName }) : t('reportInfoPerson', { name: displayName })}</Text>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const s = StyleSheet.create({
  reasons: { gap: 8 },
  reason: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCardAlt },
  reasonOn: { borderColor: C.trackPrimary, backgroundColor: C.accentDim },
  reasonTxt: { flex: 1, color: C.trackText, fontSize: 14, fontWeight: '700' },
  dot: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: C.trackTextMut, alignItems: 'center', justifyContent: 'center' },
  dotOn: { borderColor: C.trackPrimary },
  dotInner: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.trackPrimary },
  note: { minHeight: 72, marginTop: 12, backgroundColor: C.trackCardAlt, borderRadius: 12, borderWidth: 1, borderColor: C.trackBorder, color: C.trackText, fontSize: 14, padding: 12, textAlignVertical: 'top' },
  check: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, marginTop: 6 },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: C.trackTextMut, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: C.trackPrimary, borderColor: C.trackPrimary },
  checkTxt: { flex: 1, color: C.trackText, fontSize: 14, fontWeight: '700' },
});
