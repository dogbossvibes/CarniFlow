import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { ContactScreenHeader } from '@/features/contacts/ContactScreenHeader';
import { openLink } from '@/lib/openLink';
import { CLUB_WEB_PLANNER_URL } from './ClubHubScreen';
import {
  LEAD_STEPS, MEMBER_STEPS, defaultAudience, leadDone, leadProgress, memberDone,
  type GuideAudience, type GuideFacts,
} from './clubGuideModel';
import { useClubGuideT, type ClubGuideKey } from './guideI18n';
import { useClubHub } from './useClubHub';
import { GuideShareCard, GuideShareHeaderButton, shareGuide } from '@/features/help/guideShare/guideShare';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

interface Step {
  key: string;
  title: ClubGuideKey;
  sub: ClubGuideKey;
  text: ClubGuideKey;
  done: boolean;
  /** Knopf zur passenden Stelle. null = nur zum Nachlesen. */
  action: { label: string; onPress: () => void; needsNet: boolean } | null;
}

// Anleitung für Vereine (Mockup vereins-anleitung/mockup-1.png + mockup-2.png).
// Liest nur den Stand des Vereinshubs und öffnet bestehende Bildschirme. Schreibt nichts.
export default function ClubGuideScreen() {
  const router = useRouter();
  const t = useClubGuideT();
  const hub = useClubHub();
  const entry = hub.selected;
  const offline = hub.status === 'offline';
  const facts: GuideFacts = { entry, hasPlan: !!hub.plan, hasExam: !!hub.exam };
  const [audience, setAudience] = useState<GuideAudience | null>(null);
  const tab = audience ?? defaultAudience(entry);
  // undefined = noch keine eigene Wahl (erster offener Schritt ist aufgeklappt), null = alles zu.
  const [openKey, setOpenKey] = useState<string | null | undefined>(undefined);

  const group = entry?.club ? entry.groupId : null;
  const openGroup = (focus: string) => {
    if (group) router.push({ pathname: '/groups/[id]', params: { id: group, focus } } as never);
    else router.push('/club-hub' as never);
  };
  const toHubLabel = t('toHub');
  const groupAction = (label: ClubGuideKey, focus: string) =>
    ({ label: group ? t(label) : toHubLabel, onPress: () => openGroup(focus), needsNet: !!group });

  const steps: Step[] = (() => {
    if (tab === 'lead') {
      const done = leadDone(facts);
      return LEAD_STEPS.map((id): Step => {
        const base = { key: `lead-${id}`, title: `lead_${id}_title`, sub: `lead_${id}_sub`, text: `lead_${id}_text`, done: done.has(id as never), action: null } as Step;
        switch (id) {
          case 'abo': return { ...base, action: group
            ? { label: t('lead_abo_btn'), onPress: () => openGroup('club'), needsNet: true }
            : { label: t('noClubButton'), onPress: () => router.push('/club-hub' as never), needsNet: false } };
          case 'invite': return { ...base, action: groupAction('lead_invite_btn', 'invite') };
          case 'helpers': return { ...base, action: groupAction('lead_helpers_btn', 'members') };
          case 'days': return { ...base, action: groupAction('lead_days_btn', 'plans') };
          case 'exam': return { ...base, action: groupAction('lead_exam_btn', 'exams') };
          case 'computer': return { ...base, action: CLUB_WEB_PLANNER_URL
            ? { label: t('lead_computer_btn'), onPress: () => { void openLink(CLUB_WEB_PLANNER_URL!); }, needsNet: true } : null };
          case 'manage': return { ...base, action: groupAction('lead_manage_btn', 'club') };
          default: return { ...base, action: null };
        }
      });
    }
    const done = memberDone(facts);
    return MEMBER_STEPS.map((id): Step => {
      const base = { key: `member-${id}`, title: `member_${id}_title`, sub: `member_${id}_sub`, text: `member_${id}_text`, done: done.has(id as never), action: null } as Step;
      switch (id) {
        case 'join': return { ...base, action: entry ? null : { label: t('member_join_btn'), onPress: () => router.push('/groups/join' as never), needsNet: true } };
        case 'active': return { ...base, action: null };
        case 'days': return { ...base, action: groupAction('member_days_btn', 'plans') };
        case 'chat': return { ...base, action: group
          ? { label: t('member_chat_btn'), onPress: () => router.push({ pathname: '/groups/chat/[id]', params: { id: group, title: entry?.title ?? '' } } as never), needsNet: true }
          : { label: toHubLabel, onPress: () => router.push('/club-hub' as never), needsNet: false } };
        case 'exams': return { ...base, action: groupAction('member_exams_btn', 'exams') };
        default: return { ...base, action: null };
      }
    });
  })();

  // Ohne eigene Wahl ist der erste offene Schritt aufgeklappt.
  const firstOpen = steps.find(st => !st.done)?.key ?? null;
  const expanded = openKey === undefined ? firstOpen : openKey;
  const progress = leadProgress(facts);
  // Geteilt wird der Teil, der gerade offen ist (Leitung oder Mitglieder).
  const share = () => {
    void shareGuide(t(tab === 'lead' ? 'msg_lead' : 'msg_member'), tab === 'lead' ? 'verein-leitung' : 'verein-mitglied');
  };

  return (
    <View style={s.root}>
      <SafeAreaView edges={STACK_SCREEN_EDGES} style={s.flex}>
        <ContactScreenHeader title={t('title')} subtitle={entry?.club ? entry.title : undefined}
          right={<GuideShareHeaderButton label={t('share_btn')} onPress={share} testID="club-guide-share-icon" />} />
        <ScrollView contentContainerStyle={s.scroll} testID="club-guide-scroll">
          <View style={s.seg} accessibilityRole="tablist">
            {(['lead', 'member'] as const).map(a => (
              <TouchableOpacity key={a} style={[s.segItem, tab === a && s.segOn]} accessibilityRole="tab"
                accessibilityState={{ selected: tab === a }} testID={`club-guide-tab-${a}`}
                onPress={() => { setAudience(a); setOpenKey(undefined); }}>
                <Text style={[s.segText, tab === a && s.segTextOn]}>{t(a === 'lead' ? 'tabLead' : 'tabMember')}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {!entry?.club && hub.status !== 'loading' ? (
            <View style={s.info} testID="club-guide-no-club">
              <Text style={s.body}>{t('noClub')}</Text>
              <AnyvoButton style={{ marginTop: 10 }} label={t('noClubButton')} icon="card-outline" onPress={() => router.push('/club-hub' as never)} />
            </View>
          ) : null}

          {tab === 'lead' && entry?.club ? (
            <Text style={s.hint} testID="club-guide-progress" accessibilityLiveRegion="polite">{t('progress', { done: progress.done, total: progress.total })}</Text>
          ) : <Text style={s.hint}>{t('tapStep')}</Text>}

          {steps.map((st, i) => {
            const isOpen = expanded === st.key;
            const disabled = !!st.action?.needsNet && offline;
            return (
              <View key={st.key} style={[s.step, isOpen && s.stepOpen]} testID={`club-guide-step-${st.key}`}>
                <TouchableOpacity style={s.stepHead} accessibilityRole="button" accessibilityState={{ expanded: isOpen }}
                  accessibilityLabel={`${i + 1}. ${t(st.title)}${st.done ? `, ${t('done')}` : ''}`}
                  testID={`club-guide-toggle-${st.key}`} onPress={() => setOpenKey(isOpen ? null : st.key)}>
                  <View style={[s.num, st.done && s.numDone]}>
                    {st.done
                      ? <Ionicons name="checkmark" size={16} color="#04110F" accessible={false} />
                      : <Text style={s.numText}>{i + 1}</Text>}
                  </View>
                  <View style={s.flex}>
                    <Text style={s.stepTitle}>{t(st.title)}</Text>
                    {!isOpen ? <Text style={s.stepSub}>{t(st.sub)}</Text> : null}
                  </View>
                  <Ionicons name={isOpen ? 'chevron-up' : 'chevron-down'} size={16} color={C.trackTextMut} accessible={false} />
                </TouchableOpacity>
                {isOpen ? (
                  <View style={s.stepBody}>
                    <Text style={s.body}>{t(st.text)}</Text>
                    {st.action ? (
                      <AnyvoButton style={{ marginTop: 12 }} label={disabled ? t('needsNet') : st.action.label} disabled={disabled}
                        onPress={st.action.onPress} />
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })}
          <GuideShareCard title={t('share_title')} text={t('share_text')} button={t('share_btn')} onPress={share} testID="club-guide-share" />
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.trackBg },
  flex: { flex: 1 },
  scroll: { padding: 16, gap: 10, paddingBottom: 48 },
  seg: { flexDirection: 'row', borderRadius: 12, backgroundColor: C.trackCardAlt, padding: 3 },
  segItem: { flex: 1, minHeight: 40, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: C.trackPrimary },
  segText: { color: C.trackTextSec, fontSize: 14, fontWeight: '800' },
  segTextOn: { color: '#04110F' },
  info: { borderRadius: 14, borderWidth: 1, borderColor: C.trackPrimary, backgroundColor: C.accentDim, padding: 12 },
  hint: { color: C.trackTextSec, fontSize: 13, lineHeight: 19 },
  body: { color: C.trackTextSec, fontSize: 14, lineHeight: 21 },
  step: { borderRadius: 14, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard },
  stepOpen: { borderColor: C.trackPrimary },
  stepHead: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingHorizontal: 12, paddingVertical: 10 },
  num: { width: 28, height: 28, borderRadius: 14, backgroundColor: C.accentDim, alignItems: 'center', justifyContent: 'center' },
  numDone: { backgroundColor: C.trackPrimary },
  numText: { color: C.trackPrimary, fontSize: 13, fontWeight: '800' },
  stepTitle: { color: C.trackText, fontSize: 15, fontWeight: '800' },
  stepSub: { color: C.trackTextSec, fontSize: 12, marginTop: 2, lineHeight: 17 },
  stepBody: { paddingHorizontal: 12, paddingBottom: 14, paddingLeft: 52 },
});
