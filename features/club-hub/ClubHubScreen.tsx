import { useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { ContactScreenHeader } from '@/features/contacts/ContactScreenHeader';
import { isoDay } from '@/features/exam-plan/model';
import { formatExamDate } from '@/features/training-groups/exams/format';
import { useDogs } from '@/hooks/useDogs';
import { formatDate, formatTime } from '@/i18n/format';
import { showChoiceAlert } from '@/lib/choiceAlert';
import { openLink } from '@/lib/openLink';
import { daysUntil, isLead, type HubEntry } from './clubHubModel';
import { ROLE_KEY, tierLabel } from './clubHubLabels';
import { useClubHubT, type ClubHubKey } from './i18n';
import { useClubHub } from './useClubHub';
import { ClubPurchaseEntry } from './ClubPurchaseEntry';
import { useClubPackages } from './clubStore';
import type { OwnJoinRequest } from '@/features/tracking-exchange/groups/joinService';
import { leadProgress, showGuideCard, type GuideFacts } from './clubGuideModel';
import { useClubGuideT } from './guideI18n';
import { useSession } from '@/hooks/useSession';
import { hideGuideCard, useGuideCardsHidden } from '@/stores/guideCardsHidden';
import { shareGuide } from '@/features/help/guideShare/guideShare';
import { useRoleGuideT } from '@/features/help/roleGuide/roleGuideI18n';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** Adresse des Browser-Planers (Vercel-Projekt anyvo-planer, seit 06.12.2026). null = Knopf «Am Computer» ausgeblendet. */
export const CLUB_WEB_PLANNER_URL: string | null = 'https://planer.anyvo.app';


interface Tile { key: string; icon: IconName; title: ClubHubKey; sub: string; onPress: () => void }

// Vereinshub (Mockup vereinshub/mockup-vereinshub.png + mockup-zustaende.png):
// ein Ort für alles zum Verein. Jede Kachel öffnet einen bestehenden Bildschirm der
// Vereinsgruppe; der Hub selbst liest nur und ändert keine Daten.
export default function ClubHubScreen() {
  const router = useRouter();
  const t = useClubHubT();
  const tg = useClubGuideT();
  const hub = useClubHub();
  const { dogs } = useDogs();
  const [choosing, setChoosing] = useState(false);
  // Anleitungs-Karte ausblendbar (11.12.2026); zurück über Hilfe-Center › «Anleitungs-Karten zeigen».
  const { session } = useSession();
  const guideCards = useGuideCardsHidden(session?.user.id);
  const guideHidden = !guideCards.hydrated || guideCards.hidden.includes('club');
  const [guideJustHidden, setGuideJustHidden] = useState(false);
  const tr = useRoleGuideT();
  const entry = hub.selected;
  const offline = hub.status === 'offline';

  const openGroup = (groupId: string, focus?: string) =>
    router.push({ pathname: '/groups/[id]', params: focus ? { id: groupId, focus } : { id: groupId } } as never);

  const openExamBook = () => {
    const open = (d: { id: string; name: string }) => router.push({ pathname: '/dog-exams/[id]', params: { id: d.id, name: d.name } } as never);
    if (dogs.length === 0) { Alert.alert(t('examBook'), t('noDogs')); return; }
    if (dogs.length === 1) { open(dogs[0]); return; }
    showChoiceAlert(t('chooseDog'), undefined, [
      ...dogs.map(d => ({ text: d.name, onPress: () => open(d) })),
      { text: t('cancel'), style: 'cancel' as const },
    ]);
  };

  const openComputer = () => {
    if (!CLUB_WEB_PLANNER_URL) return;
    const url = CLUB_WEB_PLANNER_URL;
    Alert.alert(t('computerTitle'), t('computerText', { url }), [
      { text: t('cancel'), style: 'cancel' },
      { text: t('computerOpen'), onPress: () => { void openLink(url); } },
    ]);
  };

  const subtitle = entry ? t(ROLE_KEY[entry.role]) : undefined;
  const guideFacts: GuideFacts = { entry, hasPlan: !!hub.plan, hasExam: !!hub.exam };
  const bigGuide = showGuideCard(guideFacts);
  const guideProgress = leadProgress(guideFacts);
  const openGuide = () => router.push('/club-guide' as never);

  return (
    <View style={s.root}>
      <SafeAreaView edges={STACK_SCREEN_EDGES} style={s.flex}>
        <ContactScreenHeader title={t('title')} subtitle={subtitle} />
        <ScrollView contentContainerStyle={s.scroll} testID="club-hub-scroll"
          refreshControl={<RefreshControl refreshing={hub.status === 'loading' && hub.entries.length > 0} onRefresh={() => { void hub.reload(); }} tintColor={C.trackPrimary} />}>

          {offline && hub.savedAtMs ? (
            <View style={s.offline} accessibilityRole="alert" testID="club-hub-offline">
              <Ionicons name="cloud-offline-outline" size={16} color={C.trackWarning} accessible={false} />
              <Text style={s.offlineText}>{t('offline', { time: `${formatDate(new Date(hub.savedAtMs), { day: 'numeric', month: 'numeric' })} ${formatTime(new Date(hub.savedAtMs))}` })}</Text>
            </View>
          ) : null}

          {hub.status === 'loading' && hub.entries.length === 0 ? <Text style={s.hint} accessibilityLiveRegion="polite">{t('loading')}</Text> : null}
          {hub.status === 'error' ? <Text style={[s.body, { color: C.trackDanger }]} accessibilityRole="alert">{t('error')}</Text> : null}

          {!offline ? <OwnRequests t={t} requests={hub.ownRequests} /> : null}

          {hub.status !== 'loading' && hub.status !== 'error' && !entry ? (
            <EmptyState t={t} pending={hub.entries} offline={offline} onJoin={() => router.push('/groups/join' as never)}
              onOpen={id => openGroup(id)} />
          ) : null}

          {entry ? (
            <>
              <TouchableOpacity style={s.club} activeOpacity={0.85} disabled={hub.entries.length < 2} onPress={() => setChoosing(c => !c)}
                accessibilityRole={hub.entries.length > 1 ? 'button' : undefined}
                accessibilityLabel={hub.entries.length > 1 ? `${entry.title}, ${tierLabel(entry, t)}. ${t('switch')}` : undefined}
                accessibilityState={hub.entries.length > 1 ? { expanded: choosing } : undefined} testID="club-hub-club">
                <View style={s.clubHead}>
                  <Text style={s.clubTitle} numberOfLines={2}>{entry.title}</Text>
                  <View style={[s.pill, !entry.club && s.pillMuted]}><Text style={[s.pillText, !entry.club && s.pillTextMuted]}>{tierLabel(entry, t)}</Text></View>
                </View>
                {entry.club ? <ClubNumbers entry={entry} t={t} /> : null}
                {hub.entries.length > 1 ? <Text style={s.switch}>{t('switch')} {choosing ? '▴' : '▾'}</Text> : null}
              </TouchableOpacity>

              {choosing ? (
                <View style={s.card} testID="club-hub-chooser">
                  <Text style={s.section}>{t('chooseTitle')}</Text>
                  {hub.entries.map((e, i) => (
                    <View key={e.groupId}>
                      {i > 0 ? <View style={s.divider} /> : null}
                      <TouchableOpacity style={s.row} accessibilityRole="button" accessibilityState={{ selected: e.groupId === entry.groupId }}
                        testID={`club-hub-choose-${e.groupId}`} onPress={() => { setChoosing(false); hub.select(e.groupId); }}>
                        <View style={s.flex}>
                          <Text style={s.rowTitle}>{e.title}</Text>
                          <Text style={s.rowSub}>{`${t(ROLE_KEY[e.role])} · ${tierLabel(e, t)}`}</Text>
                        </View>
                        {e.groupId === entry.groupId ? <Ionicons name="checkmark" size={18} color={C.trackPrimary} accessible={false} /> : null}
                      </TouchableOpacity>
                    </View>
                  ))}
                  <Text style={s.hint}>{t('chooseHint')}</Text>
                </View>
              ) : null}

              {entry.club && isLead(entry) && hub.pendingRequests > 0 && !offline ? (
                <TouchableOpacity style={s.requests} activeOpacity={0.85} onPress={() => openGroup(entry.groupId, 'requests')} accessibilityRole="button"
                  accessibilityLabel={`${hub.pendingRequests === 1 ? t('requestsOne') : t('requestsMany', { n: hub.pendingRequests })}. ${t('requestsSub')}`}
                  testID="club-hub-requests">
                  <Ionicons name="person-add-outline" size={22} color={C.trackWarning} accessible={false} />
                  <View style={s.flex}>
                    <Text style={s.rowTitle}>{hub.pendingRequests === 1 ? t('requestsOne') : t('requestsMany', { n: hub.pendingRequests })}</Text>
                    <Text style={s.requestsSub}>{t('requestsSub')}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={C.trackWarning} accessible={false} />
                </TouchableOpacity>
              ) : null}

              {guideJustHidden ? (
                <Text style={s.hint} accessibilityLiveRegion="polite" testID="club-hub-guide-hidden">{tr('entry_hidden')}</Text>
              ) : null}
              {bigGuide && !guideHidden ? (
                <View style={s.guide}>
                  <TouchableOpacity style={s.guideMain} activeOpacity={0.85} onPress={openGuide} accessibilityRole="button"
                    accessibilityLabel={`${tg('cardTitle')}. ${tg('cardProgress', { done: guideProgress.done, total: guideProgress.total })}`}
                    testID="club-hub-guide">
                    <View style={s.guideIcon}><Ionicons name="help" size={20} color="#04110F" accessible={false} /></View>
                    <View style={s.flex}>
                      <Text style={s.rowTitle}>{tg('cardTitle')}</Text>
                      <Text style={s.rowSub}>{tg('cardProgress', { done: guideProgress.done, total: guideProgress.total })}</Text>
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity style={s.guideAction} accessibilityRole="button" accessibilityLabel={tg('share_btn')} testID="club-hub-guide-share"
                    onPress={() => { void shareGuide(tg('msg_lead'), 'verein-leitung'); }}>
                    <Ionicons name="share-outline" size={19} color={C.trackPrimary} accessible={false} />
                  </TouchableOpacity>
                  <TouchableOpacity style={s.guideAction} accessibilityRole="button" accessibilityLabel={tr('entry_hide')} testID="club-hub-guide-hide"
                    onPress={() => { hideGuideCard('club'); setGuideJustHidden(true); }}>
                    <Ionicons name="close" size={19} color={C.trackTextMut} accessible={false} />
                  </TouchableOpacity>
                </View>
              ) : null}

              {entry.club ? (
                <ClubContent entry={entry} hub={hub} t={t} offline={offline} openGroup={openGroup}
                  onExamBook={openExamBook} onComputer={CLUB_WEB_PLANNER_URL ? openComputer : null}
                  onChat={() => router.push({ pathname: '/groups/chat/[id]', params: { id: entry.groupId, title: entry.title } } as never)}
                  onExam={examId => router.push({ pathname: '/groups/exam/[id]', params: { id: examId, groupId: entry.groupId } } as never)}
                  onNewExam={() => router.push({ pathname: '/groups/exam/edit', params: { groupId: entry.groupId } } as never)}
                  onGround={examId => router.push({ pathname: '/groups/exam/ground', params: { examId, groupId: entry.groupId } } as never)} />
              ) : (
                <View style={s.card} testID="club-hub-not-unlocked">
                  <Text style={s.rowTitle}>{t('notUnlockedTitle')}</Text>
                  <Text style={[s.body, { marginTop: 6 }]}>{t(isLead(entry) ? 'notUnlockedLead' : 'notUnlockedMember')}</Text>
                  <View style={s.actions}>
                    <AnyvoButton style={s.flex} label={t('openGroup')} variant="secondary" disabled={offline} onPress={() => openGroup(entry.groupId)} />
                    {isLead(entry) ? <ClubPurchaseEntry groupId={entry.groupId} groupTitle={entry.title} compact /> : null}
                  </View>
                </View>
              )}
            </>
          ) : null}

          {!bigGuide && !guideHidden && hub.status !== 'loading' && hub.status !== 'error' ? (
            <TouchableOpacity style={s.guideLink} onPress={openGuide} accessibilityRole="button" testID="club-hub-guide-link">
              <Ionicons name="help-circle-outline" size={18} color={C.trackPrimary} accessible={false} />
              <Text style={s.guideLinkText}>{tg('linkSmall')} ›</Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

function ClubNumbers({ entry, t }: { entry: HubEntry; t: ReturnType<typeof useClubHubT> }) {
  const club = entry.club!;
  const plus = club.tier === 'club_plus';
  const hasSeats = club.seatLimit !== undefined && club.seatsUsed !== undefined;
  const limit = club.seatLimit ?? 0;
  const used = Math.min(club.seatsUsed ?? 0, limit);
  return (
    <View>
      <View style={s.numbers}>
        {hasSeats ? <Metric value={t('count', { used, limit })} label={t(plus ? 'activeUsed' : 'seatsUsed')} /> : null}
        <Metric value={String(entry.memberCount)} label={t('members')} />
        {club.activeUntilMs !== undefined ? <Metric value={formatDate(new Date(club.activeUntilMs))} label={t('until')} /> : null}
      </View>
      {hasSeats && limit > 0 ? (
        <View style={s.bar} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: limit, now: used }}>
          <View style={[s.barFill, { width: `${Math.round((used / limit) * 100)}%` }]} />
        </View>
      ) : null}
    </View>
  );
}

function Metric({ value, label }: { value: string; label: string }) {
  return (
    <View style={s.metric} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={s.metricValue}>{value}</Text>
      <Text style={s.metricLabel}>{label}</Text>
    </View>
  );
}

interface ContentProps {
  entry: HubEntry;
  hub: ReturnType<typeof useClubHub>;
  t: ReturnType<typeof useClubHubT>;
  offline: boolean;
  openGroup: (groupId: string, focus?: string) => void;
  onExamBook: () => void;
  onComputer: (() => void) | null;
  onChat: () => void;
  onExam: (examId: string) => void;
  onNewExam: () => void;
  onGround: (examId: string) => void;
}

function ClubContent({ entry, hub, t, offline, openGroup, onExamBook, onComputer, onChat, onExam, onNewExam, onGround }: ContentProps) {
  const lead = isLead(entry);
  const id = entry.groupId;
  const exam = hub.exam;
  const today = isoDay(new Date());
  const examLine = (() => {
    if (!exam) return t('plannerNone');
    const days = daysUntil(exam.examDate, today);
    const when = days === 0 ? t('today') : days === 1 ? t('tomorrow') : days > 1 ? t('inDays', { n: days }) : null;
    return [exam.title, formatExamDate(exam.examDate), when, exam.startersCount > 0 ? t('plannerStarters', { n: exam.startersCount }) : null]
      .filter(Boolean).join(' · ');
  })();
  const planSub = hub.plan
    ? t('tileDaysNext', { date: `${formatDate(new Date(hub.plan.startsAtMs), { weekday: 'short', day: 'numeric', month: 'numeric' })} ${formatTime(new Date(hub.plan.startsAtMs))}` })
    : t('tileDaysNone');

  const tiles: Tile[] = [
    ...(lead ? [{ key: 'members', icon: 'people-outline' as IconName, title: 'tileMembers' as ClubHubKey, sub: t('tileMembersSub'), onPress: () => openGroup(id, 'members') }] : []),
    { key: 'plans', icon: 'calendar-outline', title: 'tileDays', sub: planSub, onPress: () => openGroup(id, 'plans') },
    { key: 'training', icon: 'play-circle-outline', title: 'tileTraining', sub: t('tileTrainingSub'), onPress: () => openGroup(id, 'training') },
    { key: 'chat', icon: 'chatbubbles-outline', title: 'tileChat', sub: t('tileChatSub'), onPress: onChat },
    ...(lead ? [
      { key: 'invite', icon: 'qr-code-outline' as IconName, title: 'tileInvite' as ClubHubKey, sub: t('tileInviteSub'), onPress: () => openGroup(id, 'invite') },
      { key: 'abo', icon: 'card-outline' as IconName, title: 'tileAbo' as ClubHubKey, sub: t('tileAboSub'), onPress: () => openGroup(id, 'club') },
    ] : []),
  ];

  return (
    <>
      {entry.club?.tier === 'club_plus' && !lead && entry.club.mySeat ? (
        <View style={s.plus}><Text style={s.plusText}>{t('plusMember')}</Text></View>
      ) : null}

      <View style={s.planner} testID="club-hub-planner">
        <TouchableOpacity style={s.plannerHead} disabled={offline} accessibilityRole="button" accessibilityLabel={`${t('planner')}. ${examLine}`}
          onPress={() => (exam ? onExam(exam.examId) : openGroup(id, 'exams'))} testID="club-hub-planner-open">
          <Ionicons name="ribbon" size={24} color={C.trackPrimary} accessible={false} />
          <View style={s.flex}>
            <Text style={s.plannerTitle}>{t('planner')}</Text>
            <Text style={s.plannerSub}>{examLine}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={C.trackTextMut} accessible={false} />
        </TouchableOpacity>
        <View style={s.chips}>
          <Chip label={t('chipExams')} disabled={offline} onPress={() => openGroup(id, 'exams')} testID="club-hub-chip-exams" />
          {hub.canPlanExam ? <Chip label={t('chipNew')} disabled={offline} onPress={onNewExam} testID="club-hub-chip-new" /> : null}
          {lead && exam ? <Chip label={t('chipGround')} disabled={offline} onPress={() => onGround(exam.examId)} testID="club-hub-chip-ground" /> : null}
          {lead && onComputer ? <Chip label={t('chipComputer')} disabled={offline} onPress={onComputer} testID="club-hub-chip-computer" /> : null}
        </View>
        <TouchableOpacity style={s.bookLink} accessibilityRole="button" onPress={onExamBook} testID="club-hub-exam-book">
          <Text style={s.bookText}>{t('examBook')} ›</Text>
        </TouchableOpacity>
      </View>

      <View style={s.tiles}>
        {tiles.map(tile => (
          <TouchableOpacity key={tile.key} style={[s.tile, offline && s.tileOff]} disabled={offline} onPress={tile.onPress} activeOpacity={0.85}
            accessibilityRole="button" accessibilityLabel={`${t(tile.title)}. ${offline ? t('needsNet') : tile.sub}`}
            accessibilityState={{ disabled: offline }} testID={`club-hub-tile-${tile.key}`}>
            <Ionicons name={tile.icon} size={20} color={C.trackPrimary} accessible={false} />
            <Text style={s.tileTitle}>{t(tile.title)}</Text>
            <Text style={s.tileSub}>{offline ? t('needsNet') : tile.sub}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </>
  );
}

function Chip({ label, onPress, disabled, testID }: { label: string; onPress: () => void; disabled?: boolean; testID?: string }) {
  return (
    <TouchableOpacity style={[s.chip, disabled && s.tileOff]} onPress={onPress} disabled={disabled} accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }} testID={testID}>
      <Text style={s.chipText}>{label}</Text>
    </TouchableOpacity>
  );
}

const EMPTY_STEPS: readonly (readonly [ClubHubKey, ClubHubKey])[] = [
  ['emptyStep1Title', 'emptyStep1Sub'],
  ['emptyStep2Title', 'emptyStep2Sub'],
  ['emptyStep3Title', 'emptyStep3Sub'],
];

/** «Anfrage gesendet»: eigene offene Beitrittsanfragen, damit nach dem Senden niemand vor einer leeren Seite steht. */
function OwnRequests({ t, requests }: { t: ReturnType<typeof useClubHubT>; requests: readonly OwnJoinRequest[] }) {
  if (requests.length === 0) return null;
  return (
    <View style={{ gap: 8 }} testID="club-hub-own-requests">
      {requests.map(r => (
        <View key={r.requestId} style={s.ownRequest} accessible accessibilityLabel={`${t('ownRequestTitle')}. ${t('ownRequestSub', { group: r.groupTitle })}`}>
          <Ionicons name="hourglass-outline" size={22} color={C.trackPrimary} accessible={false} />
          <View style={s.flex}>
            <Text style={s.rowTitle}>{t('ownRequestTitle')}</Text>
            <Text style={s.rowSub}>{t('ownRequestSub', { group: r.groupTitle })}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

function EmptyState({ t, pending, offline, onJoin, onOpen }: {
  t: ReturnType<typeof useClubHubT>; pending: HubEntry[]; offline: boolean;
  onJoin: () => void; onOpen: (groupId: string) => void;
}) {
  const leadGroups = pending.filter(e => !e.club && isLead(e));
  const { packages } = useClubPackages();
  return (
    <View testID="club-hub-empty">
      <View style={s.empty}>
        <Ionicons name="business-outline" size={44} color={C.trackPrimary} accessible={false} />
        <Text style={s.emptyTitle} accessibilityRole="header">{t('emptyTitle')}</Text>
        <Text style={[s.body, { textAlign: 'center' }]}>{t('emptyText')}</Text>
      </View>
      <View style={[s.card, { marginBottom: 12 }]} testID="club-hub-empty-steps">
        {EMPTY_STEPS.map(([title, sub], i) => (
          <View key={title} style={s.step} accessible accessibilityLabel={`${i + 1}. ${t(title)}. ${t(sub)}`}>
            <View style={s.stepNum}><Text style={s.stepNumText}>{i + 1}</Text></View>
            <View style={s.flex}>
              <Text style={s.rowTitle}>{t(title)}</Text>
              <Text style={s.rowSub}>{t(sub)}</Text>
            </View>
          </View>
        ))}
      </View>
      <ClubPurchaseEntry groupId={null} buyLabel={t('viewOffer')} />
      <Text style={[s.hint, { marginTop: 10, textAlign: 'center' }]}>{t(packages.length > 0 ? 'emptyPayHint' : 'emptyMailHint')}</Text>
      <Text style={[s.section, { marginTop: 18 }]}>{t('memberSection')}</Text>
      <AnyvoButton label={t('joinCodeOrLink')} icon="enter-outline" variant="secondary" disabled={offline} onPress={onJoin} />
      {leadGroups.length > 0 ? (
        <View style={[s.card, { marginTop: 16 }]}>
          <Text style={s.section}>{t('notUnlockedTitle')}</Text>
          {leadGroups.map((e, i) => (
            <View key={e.groupId}>
              {i > 0 ? <View style={s.divider} /> : null}
              <TouchableOpacity style={s.row} accessibilityRole="button" disabled={offline} onPress={() => onOpen(e.groupId)}>
                <View style={s.flex}>
                  <Text style={s.rowTitle}>{e.title}</Text>
                  <Text style={s.rowSub}>{`${t(ROLE_KEY[e.role])} · ${t('notUnlocked')}`}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={C.trackTextMut} accessible={false} />
              </TouchableOpacity>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.trackBg },
  flex: { flex: 1 },
  scroll: { padding: 16, gap: 12, paddingBottom: 48 },
  section: { color: C.trackTextMut, fontSize: 11, fontWeight: '900', letterSpacing: 1.2, textTransform: 'uppercase', marginBottom: 6 },
  body: { color: C.trackTextSec, fontSize: 14, lineHeight: 21 },
  hint: { color: C.trackTextMut, fontSize: 13, lineHeight: 19 },
  card: { borderRadius: 16, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard, padding: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8 },
  rowTitle: { color: C.trackText, fontSize: 15, fontWeight: '700' },
  rowSub: { color: C.trackTextSec, fontSize: 12, marginTop: 2, lineHeight: 17 },
  divider: { height: 1, backgroundColor: C.trackBorder },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 },
  offline: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, backgroundColor: 'rgba(255,181,71,0.12)', paddingHorizontal: 12, paddingVertical: 10 },
  offlineText: { flex: 1, color: C.trackWarning, fontSize: 13, fontWeight: '700' },
  club: { borderRadius: 18, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard, padding: 14 },
  clubHead: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  clubTitle: { flex: 1, minWidth: 140, color: C.trackText, fontSize: 19, fontWeight: '900' },
  pill: { borderRadius: 999, borderWidth: 1, borderColor: C.trackPrimary, paddingHorizontal: 10, paddingVertical: 3 },
  pillMuted: { borderColor: C.trackBorder },
  pillText: { color: C.trackPrimary, fontSize: 12, fontWeight: '800' },
  pillTextMuted: { color: C.trackTextSec },
  numbers: { flexDirection: 'row', flexWrap: 'wrap', gap: 18, marginTop: 12 },
  metric: { minWidth: 70 },
  metricValue: { color: C.trackText, fontSize: 17, fontWeight: '800' },
  metricLabel: { color: C.trackTextSec, fontSize: 12, marginTop: 1 },
  bar: { height: 6, borderRadius: 3, backgroundColor: C.trackCardAlt, overflow: 'hidden', marginTop: 12 },
  barFill: { height: 6, borderRadius: 3, backgroundColor: C.trackPrimary },
  switch: { color: C.trackPrimary, fontSize: 13, fontWeight: '700', marginTop: 12 },
  plus: { borderRadius: 12, backgroundColor: C.accentDim, padding: 12 },
  plusText: { color: C.trackText, fontSize: 13, fontWeight: '700', lineHeight: 19 },
  planner: { borderRadius: 18, borderWidth: 1, borderColor: C.trackPrimary, backgroundColor: C.accentDim, padding: 14 },
  plannerHead: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  plannerTitle: { color: C.trackText, fontSize: 17, fontWeight: '900' },
  plannerSub: { color: C.trackTextSec, fontSize: 13, marginTop: 2, lineHeight: 18 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  chip: { minHeight: 36, justifyContent: 'center', borderRadius: 10, backgroundColor: C.trackCardAlt, paddingHorizontal: 12 },
  chipText: { color: C.trackPrimary, fontSize: 13, fontWeight: '800' },
  bookLink: { minHeight: 40, justifyContent: 'center', marginTop: 6 },
  bookText: { color: C.trackTextSec, fontSize: 13, fontWeight: '700' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexGrow: 1, flexBasis: '45%', minHeight: 92, borderRadius: 14, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard, padding: 12, gap: 4 },
  tileOff: { opacity: 0.45 },
  tileTitle: { color: C.trackText, fontSize: 14, fontWeight: '800' },
  tileSub: { color: C.trackTextSec, fontSize: 12, lineHeight: 16 },
  guide: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 64, borderRadius: 16, borderWidth: 2, borderColor: C.trackPrimary, backgroundColor: C.accentDim, paddingLeft: 12, paddingRight: 4 },
  guideMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 10 },
  guideAction: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  guideIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: C.trackPrimary, alignItems: 'center', justifyContent: 'center' },
  guideLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, marginTop: 4 },
  guideLinkText: { color: C.trackPrimary, fontSize: 14, fontWeight: '800' },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 24, paddingHorizontal: 8 },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 7 },
  stepNum: { width: 24, height: 24, borderRadius: 12, backgroundColor: C.trackPrimary, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  stepNumText: { color: '#04110F', fontSize: 13, fontWeight: '900' },
  requests: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(255,181,71,0.45)', backgroundColor: 'rgba(255,181,71,0.12)', padding: 12 },
  requestsSub: { color: C.trackWarning, fontSize: 12, marginTop: 2, lineHeight: 17 },
  ownRequest: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 14, borderWidth: 1, borderColor: C.trackPrimary, backgroundColor: C.accentDim, padding: 12 },
  emptyTitle: { color: C.trackText, fontSize: 19, fontWeight: '900', textAlign: 'center' },
});
