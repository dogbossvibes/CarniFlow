import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useSession } from '@/hooks/useSession';
import { useT } from '@/i18n';
import { formatDate } from '@/i18n/format';
import { getMyUmfragen, getUmfrageResults } from '@/services/umfrageService';
import { useUmfrageT } from '@/features/umfrage/i18n';
import { listState, type ListState } from '@/features/umfrage/createModel';
import { bestDate, localDate, type PollDate, type PollResults } from '@/features/umfrage/model';
import type { TrainerUmfrage } from '@/types/umfrage';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

type Tab = 'open' | 'fixed' | 'all';
// Rücklauf nur für die neuesten Umfragen nachladen, damit die Liste schnell bleibt.
const DETAIL_LIMIT = 12;

const shortDate = (tm: Pick<PollDate, 'datum' | 'von'>) => {
  const d = localDate(tm.datum, tm.von);
  return d ? formatDate(d, { weekday: 'short', day: '2-digit', month: '2-digit' }) : tm.datum;
};

/**
 * Meine Umfragen (Mockup terminumfrage/mockup-terminumfrage.png, Bild 3): lädt bei jeder
 * Rückkehr neu (vorher blieb die Liste nach dem Senden leer) und zeigt den Rücklauf.
 */
export default function MeineUmfragenScreen() {
  const router = useRouter();
  const { session } = useSession();
  const { t: tApp } = useT();
  const t = useUmfrageT();
  const [umfragen, setUmfragen] = useState<TrainerUmfrage[]>([]);
  const [details, setDetails] = useState<Record<string, PollResults>>({});
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('open');
  const [now, setNow] = useState(() => Date.now());
  const uid = session?.user.id;

  useFocusEffect(useCallback(() => {
    if (!uid) return;
    let alive = true;
    void getMyUmfragen(uid).then(async list => {
      if (!alive) return;
      setUmfragen(list);
      setNow(Date.now());
      setLoading(false);
      const res = await Promise.all(list.slice(0, DETAIL_LIMIT).map(u => getUmfrageResults(u.id)));
      if (!alive) return;
      const next: Record<string, PollResults> = {};
      for (const r of res) if (r.results) next[r.results.id] = r.results;
      setDetails(next);
    });
    return () => { alive = false; };
  }, [uid]));

  const rows = useMemo(() => umfragen.map(u => {
    const d = details[u.id] ?? null;
    const state: ListState = listState({ status: u.status, festgelegt: !!(d?.festgelegtTerminId ?? u.festgelegt_termin_id), antwortBis: d?.antwortBis ?? null }, now);
    return { u, d, state };
  }), [umfragen, details, now]);
  const openCount = rows.filter(r => r.state === 'open' || r.state === 'overdue').length;
  const shown = rows.filter(r => tab === 'all' || (tab === 'open' ? r.state === 'open' || r.state === 'overdue' : r.state === 'fixed' || r.state === 'closed'));
  const back = () => { if (router.canGoBack()) router.back(); else router.replace('/trainer-hub'); };

  return (
    <SafeAreaView style={S.container} edges={STACK_SCREEN_EDGES}>
      <View style={S.topBar}>
        <TouchableOpacity onPress={back} style={S.back} hitSlop={8} accessibilityRole="button" accessibilityLabel={tApp('common.back')}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
      </View>
      <View style={S.header}>
        <Text style={S.title} accessibilityRole="header">{t('myTitle')}</Text>
        {!loading && umfragen.length > 0 ? <Text style={S.sub}>{t('mySub', { open: openCount, done: rows.length - openCount })}</Text> : null}
      </View>

      {loading ? (
        <ActivityIndicator color={C.accent} style={{ marginTop: 40 }} />
      ) : umfragen.length === 0 ? (
        <View style={S.empty}>
          <Ionicons name="calendar-outline" size={34} color={C.textMuted} />
          <Text style={S.emptyTxt}>{t('listEmpty')}</Text>
          <TouchableOpacity style={S.createBtn} onPress={() => router.push('/umfrage')} accessibilityRole="button">
            <Text style={S.createTxt}>{t('listNew')}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <View style={S.seg}>
            {(['open', 'fixed', 'all'] as const).map(k => (
              <TouchableOpacity key={k} style={[S.segItem, tab === k && S.segOn]} onPress={() => setTab(k)}
                accessibilityRole="tab" accessibilityState={{ selected: tab === k }} testID={`polls-tab-${k}`}>
                <Text style={[S.segTxt, tab === k && S.segTxtOn]}>{t(k === 'open' ? 'tabOpen' : k === 'fixed' ? 'tabFixed' : 'tabAll')}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={S.list}>
            {shown.length === 0 ? <Text style={S.emptyTab}>{t('listEmptyTab')}</Text> : null}
            {shown.map(({ u, d, state }) => {
              const live = state === 'open';
              const fixed = d?.termine.find(x => x.id === d.festgelegtTerminId) ?? null;
              const best = d && !fixed ? bestDate(d.termine) : null;
              const pct = d && d.invited > 0 ? Math.min(100, Math.round((d.answered / d.invited) * 100)) : 0;
              const badge = state === 'fixed' ? t('fixed') : state === 'closed' ? t('statusDone') : state === 'overdue' ? t('listOverdue')
                : d?.antwortBis ? t('listLiveDeadline', { date: formatDate(new Date(d.antwortBis), { weekday: 'short', day: '2-digit', month: '2-digit' }) }) : t('listLive');
              return (
                <TouchableOpacity key={u.id} style={[S.card, live && S.cardLive]} onPress={() => router.push(`/umfrage/${u.id}`)} activeOpacity={0.85}
                  accessibilityRole="button" testID={`polls-card-${u.id}`}>
                  <View style={S.cardHead}>
                    <Text style={[S.badge, state === 'overdue' && S.badgeWarn, (state === 'fixed' || state === 'closed') && S.badgeMuted]}>{badge}</Text>
                    <Text style={S.cardDate}>{formatDate(new Date(u.created_at), { day: '2-digit', month: '2-digit' })}</Text>
                  </View>
                  <Text style={S.cardTitle} numberOfLines={2}>{u.titel || u.training_arten.join(' · ') || tApp('poll.title')}</Text>
                  {fixed && d ? (
                    <Text style={S.cardMeta}>{`✓ ${t('listFixed', { date: `${shortDate(fixed)} · ${fixed.von}`, count: d.zugesagt })}`}</Text>
                  ) : d ? (
                    <>
                      <Text style={S.cardMeta}>{[d.groups.map(g => g.title).join(', ') || null, t('listSlots', { count: d.termine.length })].filter(Boolean).join(' · ')}</Text>
                      <View style={S.bar}><View style={[S.barFill, { width: `${pct}%` }]} /></View>
                      <Text style={S.cardMeta}>{[t('listAnswered', { answered: d.answered, invited: d.invited }), best ? t('listBest', { date: shortDate(best) }) : null].filter(Boolean).join(' · ')}</Text>
                    </>
                  ) : u.notiz ? <Text style={S.cardMeta} numberOfLines={1}>{u.notiz}</Text> : null}
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity style={S.newBtn} onPress={() => router.push('/umfrage')} accessibilityRole="button" testID="polls-new">
              <Text style={S.newTxt}>{t('listNew')}</Text>
            </TouchableOpacity>
          </ScrollView>
        </>
      )}
    </SafeAreaView>
  );
}

const S = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  topBar: { paddingHorizontal: 12, paddingTop: 4 },
  back:   { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  header: { paddingHorizontal: 20, paddingBottom: 12 },
  title:  { color: C.white, fontSize: 26, fontWeight: '800' },
  sub:    { color: C.textMuted, fontSize: 13, marginTop: 4 },
  empty:  { alignItems: 'center', marginTop: 50, gap: 12, paddingHorizontal: 24 },
  emptyTxt: { color: C.textMuted, fontSize: 14, textAlign: 'center' },
  emptyTab: { color: C.textMuted, fontSize: 14, textAlign: 'center', marginVertical: 24 },
  createBtn:{ backgroundColor: C.accent, borderRadius: 12, paddingHorizontal: 18, minHeight: 44, justifyContent: 'center' },
  createTxt:{ color: C.accentText, fontSize: 14, fontWeight: '800' },
  seg:     { flexDirection: 'row', marginHorizontal: 16, marginBottom: 12, padding: 4, borderRadius: 14, backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  segItem: { flex: 1, minHeight: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  segOn:   { backgroundColor: C.accentDim },
  segTxt:  { color: C.textMuted, fontSize: 13, fontWeight: '700' },
  segTxtOn:{ color: C.accent },
  list:    { paddingHorizontal: 16, paddingBottom: 32 },
  card:    { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 14, marginBottom: 10, gap: 4 },
  cardLive:{ borderColor: C.accentMid },
  cardHead:{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 },
  cardDate:{ color: C.textMuted, fontSize: 12, fontWeight: '600' },
  badge:   { flexShrink: 1, fontSize: 11, fontWeight: '800', color: C.accent, backgroundColor: C.accentDim, borderRadius: 10, paddingHorizontal: 9, paddingVertical: 4, overflow: 'hidden' },
  badgeWarn:{ color: C.warning, backgroundColor: C.warningDim },
  badgeMuted:{ color: C.textMuted, backgroundColor: C.cardAlt },
  cardTitle:{ color: C.white, fontSize: 16, fontWeight: '800' },
  cardMeta:{ color: C.textMuted, fontSize: 12, lineHeight: 17 },
  bar:     { height: 6, borderRadius: 3, backgroundColor: C.cardAlt, overflow: 'hidden', marginVertical: 4 },
  barFill: { height: 6, borderRadius: 3, backgroundColor: C.accent },
  newBtn:  { minHeight: 52, borderRadius: 16, borderWidth: 1, borderStyle: 'dashed', borderColor: C.accentMid, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  newTxt:  { color: C.accent, fontSize: 15, fontWeight: '800' },
});
