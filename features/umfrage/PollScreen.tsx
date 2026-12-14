import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { useToast } from '@/components/ui/Toast';
import { useSession } from '@/hooks/useSession';
import { haptic } from '@/lib/haptics';
import { useT } from '@/i18n';
import { formatDate } from '@/i18n/format';
import { createOwnEvent } from '@/services/calendarService';
import { erinnernUmfrage, festlegenUmfrage, getUmfrageResults, saveAntwort, setTeilnahme } from '@/services/umfrageService';
import type { Antwort } from '@/types/umfrage';
import { useUmfrageT } from './i18n';
import { bestDate, localDate, peopleInGroup, pollTitle, unanswered, type PollDate, type PollResults } from './model';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

const ANSWERS: { v: Antwort; key: 'yes' | 'maybe' | 'no'; color: string; fg: string }[] = [
  { v: 'ja', key: 'yes', color: C.accent, fg: C.accentText },
  { v: 'evtl', key: 'maybe', color: C.warning, fg: '#1B1300' },
  { v: 'nein', key: 'no', color: C.danger, fg: '#FFFFFF' },
];
const MARK: Record<Antwort, { txt: string; color: string }> = {
  ja: { txt: '✓', color: C.accent }, evtl: { txt: '?', color: C.warning }, nein: { txt: '✕', color: C.danger },
};

function dateLabel(t: Pick<PollDate, 'datum' | 'von'>): string {
  const d = localDate(t.datum, t.von);
  return d ? formatDate(d, { weekday: 'short', day: '2-digit', month: '2-digit' }) : t.datum;
}

/**
 * Terminumfrage: Antworten (Eingeladene), Übersicht mit Gruppenfilter, Erinnern und
 * Festlegen (Trainer:in), Teilnahme und Warteliste nach dem Festlegen
 * (Mockup trainerhub/mockup-2-terminumfrage-gruppen.png).
 */
export function PollScreen({ umfrageId }: { umfrageId: string }) {
  const router = useRouter();
  const t = useUmfrageT();
  const { t: tApp } = useT();
  const { showToast, toast } = useToast();
  const { session } = useSession();
  const [data, setData] = useState<PollResults | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [draft, setDraft] = useState<Record<string, Antwort>>({});
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { results, error } = await getUmfrageResults(umfrageId);
    if (error) { setState(s => (s === 'ready' ? s : 'error')); return; }
    if (!results) { setState('missing'); return; }
    setData(results);
    setDraft(results.mine);
    setState('ready');
  }, [umfrageId]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const fixed = useMemo(() => data?.termine.find(x => x.id === data.festgelegtTerminId) ?? null, [data]);
  const best = useMemo(() => (data ? bestDate(data.termine) : null), [data]);
  // Rangliste: für die Trainer:in stehen die Termine mit den meisten Zusagen oben (Reihenfolge der Tabelle bleibt).
  const ranked = useMemo(() => {
    if (!data) return [];
    return data.isTrainer ? [...data.termine].sort((a, b) => b.ja - a.ja || b.evtl - a.evtl) : data.termine;
  }, [data]);
  const people = useMemo(() => (data ? peopleInGroup(data.people, filter) : []), [data, filter]);

  const back = () => { if (router.canGoBack()) router.back(); else router.replace('/umfrage/meine'); };

  const save = async () => {
    const uid = session?.user.id;
    if (!uid || !data) return;
    setBusy(true);
    let ok = true;
    for (const [terminId, antwort] of Object.entries(draft)) {
      if (data.mine[terminId] === antwort) continue;
      const { error } = await saveAntwort(terminId, data.id, uid, antwort);
      if (error) ok = false;
    }
    setBusy(false);
    if (ok) { haptic.success(); showToast(t('saved')); void load(); } else { haptic.error(); showToast(t('saveFailed')); }
  };

  const remind = async () => {
    if (!data) return;
    setBusy(true);
    const { reminded, error } = await erinnernUmfrage(data.id);
    setBusy(false);
    showToast(reminded !== null ? t('reminded', { count: reminded }) : error === 'too_soon' ? t('remindTooSoon') : t('errFailed'));
    if (reminded !== null) void load();
  };

  const fix = (termin: PollDate) => Alert.alert(t('fixTitle'), t('fixBody'), [
    { text: tApp('common.cancel'), style: 'cancel' },
    { text: t('fix', { date: dateLabel(termin) }), onPress: () => {
      if (!data) return;
      setBusy(true);
      void festlegenUmfrage(data.id, termin.id).then(({ ok }) => {
        setBusy(false);
        if (ok) { haptic.success(); void load(); } else { haptic.error(); showToast(t('fixFailed')); }
      });
    } },
  ]);

  const teilnahme = async (zusage: boolean) => {
    if (!data) return;
    setBusy(true);
    const status = await setTeilnahme(data.id, zusage);
    setBusy(false);
    if (status) { haptic.success(); void load(); } else { haptic.error(); showToast(t('errFailed')); }
  };

  const toCalendar = async () => {
    const uid = session?.user.id;
    if (!uid || !data || !fixed) return;
    const start = localDate(fixed.datum, fixed.von);
    const end = localDate(fixed.datum, fixed.bis || fixed.von);
    if (!start) return;
    const { error } = await createOwnEvent(uid, {
      dog_id: null, dog_ids: [], trainer_id: null, type: 'training', types: ['training'],
      title: pollTitle(data, tApp('poll.title')), start_at: start.toISOString(),
      end_at: end && end > start ? end.toISOString() : null, location: fixed.ort, discipline: null,
      notes: data.notiz, reminder_minutes: [60], repeat: 'none',
    });
    if (error) { haptic.error(); showToast(t('calendarFailed')); } else { haptic.success(); showToast(t('calendarDone')); }
  };

  const title = data ? pollTitle(data, tApp('poll.title')) : tApp('poll.title');

  return (
    <SafeAreaView style={s.safe} edges={STACK_SCREEN_EDGES}>
      <View style={s.header}>
        <TouchableOpacity style={s.iconBtn} onPress={back} hitSlop={8} accessibilityRole="button" accessibilityLabel={tApp('common.back')}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <View style={s.headerText}>
          <Text style={s.headerTitle} numberOfLines={1} accessibilityRole="header">{title}</Text>
          {data ? <Text style={s.headerSub} numberOfLines={1}>
            {`${t('byTrainer', { name: data.trainerName })} · ${data.status === 'offen' ? t('statusOpen') : t('statusDone')}`}
          </Text> : null}
        </View>
        <View style={s.iconBtnGhost} />
      </View>

      {state === 'loading' ? <ActivityIndicator color={C.accent} style={{ marginTop: 40 }} /> : null}
      {state === 'missing' || state === 'error' ? (
        <View style={s.center}>
          <Text style={s.centerTxt} accessibilityRole="alert">{state === 'missing' ? t('notFound') : t('loadFailed')}</Text>
          {state === 'error' ? <AnyvoButton label={t('retry')} variant="secondary" onPress={() => { setState('loading'); void load(); }} /> : null}
        </View>
      ) : null}

      {state === 'ready' && data ? (
        <ScrollView contentContainerStyle={s.content}>
          {data.notiz ? <Text style={s.note}>{data.notiz}</Text> : null}
          <Text style={s.meta}>
            {[data.antwortBis ? t('deadlineInfo', { date: formatDate(new Date(data.antwortBis), { weekday: 'short', day: '2-digit', month: '2-digit' }) }) : null,
              data.isTrainer ? t('answeredInfo', { answered: data.answered, invited: data.invited }) : null].filter(Boolean).join(' · ')}
          </Text>

          {fixed ? (
            <View style={s.fixedCard} testID="poll-fixed">
              <View style={s.fixedHead}>
                <Text style={s.fixedTitle}>{`${t('fixed')} ✓`}</Text>
                {!data.isTrainer ? <Text style={s.pill}>{data.myTeilnahme === 'zugesagt' ? t('myIn') : data.myTeilnahme === 'warteliste' ? t('myWait')
                  : data.myTeilnahme === 'abgesagt' ? t('myOut') : t('myNone')}</Text> : null}
              </View>
              <Text style={s.fixedDate}>{dateLabel(fixed)}</Text>
              <Text style={s.fixedSub}>{`${fixed.von}${fixed.bis && fixed.bis !== fixed.von ? `–${fixed.bis}` : ''}${fixed.ort ? ` · ${fixed.ort}` : ''}`}</Text>
              <Text style={s.fixedSub}>
                {[data.plaetze ? t('seatsTaken', { taken: data.zugesagt, seats: data.plaetze }) : t('seatsTakenOpen', { taken: data.zugesagt }),
                  data.warteliste ? t('waiting', { count: data.warteliste }) : null].filter(Boolean).join(' · ')}
              </Text>
            </View>
          ) : null}

          {fixed && !data.isTrainer ? (
            <View style={s.actions}>
              {data.myTeilnahme === 'zugesagt' || data.myTeilnahme === 'warteliste' ? null
                : <AnyvoButton label={t('join')} icon="checkmark" onPress={() => { void teilnahme(true); }} loading={busy} />}
              <AnyvoButton label={t('calendar')} icon="calendar-outline" variant="secondary" onPress={() => { void toCalendar(); }} />
              {data.myTeilnahme === 'zugesagt' || data.myTeilnahme === 'warteliste'
                ? <AnyvoButton label={t('cancel')} variant="danger" onPress={() => { void teilnahme(false); }} loading={busy} /> : null}
              {data.myTeilnahme === 'warteliste' ? <Text style={s.hint}>{t('waitInfo')}</Text> : null}
              <Text style={s.hint}>{t('privacyInfo')}</Text>
            </View>
          ) : null}

          {/* Termine mit Zahlen; Eingeladene stimmen ab, Trainer:in legt fest. */}
          {!fixed ? ranked.map(tm => {
            const isBest = best?.id === tm.id && data.isTrainer;
            const share = data.invited > 0 ? Math.min(100, Math.round((tm.ja / data.invited) * 100)) : 0;
            return (
              <View key={tm.id} style={[s.date, isBest && s.dateBest]} testID={`poll-date-${tm.id}`}>
                {isBest ? <Text style={s.crown}>{`👑 ${t('bestCrown')}`}</Text> : null}
                <View style={s.dateRow}>
                  <View style={s.flex}>
                    <Text style={s.dateTitle}>{dateLabel(tm)}</Text>
                    <Text style={s.dateSub}>{`${tm.von}${tm.bis && tm.bis !== tm.von ? `–${tm.bis}` : ''}${tm.ort ? ` · ${tm.ort}` : ''}`}</Text>
                  </View>
                  <Text style={s.counts}>
                    <Text style={{ color: C.accent }}>{`✓ ${tm.ja}`}</Text>{'   '}
                    <Text style={{ color: C.warning }}>{`? ${tm.evtl}`}</Text>{'   '}
                    <Text style={{ color: C.danger }}>{`✕ ${tm.nein}`}</Text>
                  </Text>
                </View>
                {data.isTrainer ? <View style={s.share}><View style={[s.shareFill, { width: `${share}%` }]} /></View> : null}
                {data.canAnswer ? (
                  <View style={s.answerRow}>
                    {ANSWERS.map(a => {
                      const on = draft[tm.id] === a.v;
                      return (
                        <TouchableOpacity key={a.v} style={[s.answer, on && { backgroundColor: a.color, borderColor: a.color }]}
                          onPress={() => setDraft(d => ({ ...d, [tm.id]: a.v }))}
                          accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${dateLabel(tm)}: ${t(a.key)}`}>
                          <Text style={[s.answerTxt, on && { color: a.fg }]}>{t(a.key)}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ) : null}
                {data.isTrainer && data.status === 'offen' ? (
                  <TouchableOpacity style={s.fixBtn} onPress={() => fix(tm)} disabled={busy} accessibilityRole="button" testID={`poll-fix-${tm.id}`}>
                    <Text style={s.fixTxt}>{t('fix', { date: dateLabel(tm) })}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            );
          }) : null}

          {data.canAnswer && !fixed ? (
            <AnyvoButton label={t('save')} onPress={() => { void save(); }} loading={busy}
              disabled={data.termine.every(tm => draft[tm.id] === data.mine[tm.id])} />
          ) : null}
          {!data.isTrainer && !data.canAnswer && !fixed ? <Text style={s.hint}>{t('closedInfo')}</Text> : null}

          {data.isTrainer && !fixed && best ? (
            <View style={s.summary}>
              <Text style={s.summaryTxt}>{t('best', { date: dateLabel(best), yes: best.ja })}</Text>
              {data.plaetze && best.ja > data.plaetze ? <Text style={s.summarySub}>{t('bestSeats', { seats: data.plaetze, wait: best.ja - data.plaetze })}</Text> : null}
            </View>
          ) : null}

          {data.isTrainer && !fixed && unanswered(data.people) > 0 ? (
            <View style={s.warn}>
              <Text style={s.warnTxt}>{t('remindInfo', { count: unanswered(data.people) })}</Text>
              <TouchableOpacity onPress={() => { void remind(); }} disabled={busy} accessibilityRole="button" testID="poll-remind">
                <Text style={s.warnBtn}>{t('remind')}</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {/* Personen: Trainer:in alle (mit Gruppenfilter), Eingeladene nur erlaubte Namen. */}
          {data.people.length > 0 ? (
            <>
              {data.isTrainer && data.groups.length > 1 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.seg}>
                  {[{ groupId: null as string | null, title: t('all') }, ...data.groups].map(g => (
                    <TouchableOpacity key={g.groupId ?? 'all'} style={[s.segItem, filter === g.groupId && s.segOn]} onPress={() => setFilter(g.groupId)}
                      accessibilityRole="tab" accessibilityState={{ selected: filter === g.groupId }}>
                      <Text style={[s.segTxt, filter === g.groupId && s.segTxtOn]} numberOfLines={1}>{g.title}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              ) : null}
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={s.table}>
                  <View style={s.tr}>
                    <Text style={[s.th, s.nameCol]} />
                    {data.termine.map(tm => <Text key={tm.id} style={[s.th, s.cell]}>{dateLabel(tm)}</Text>)}
                    {fixed && data.isTrainer ? <Text style={[s.th, s.cell]} /> : null}
                  </View>
                  {people.map(p => (
                    <View key={p.userId} style={s.tr}>
                      <Text style={[s.td, s.nameCol]} numberOfLines={1}>{p.name}</Text>
                      {data.termine.map(tm => {
                        const a = p.answers[tm.id];
                        return <Text key={tm.id} style={[s.td, s.cell, { color: a ? MARK[a].color : C.subtle, fontWeight: '900' }]}>{a ? MARK[a].txt : '·'}</Text>;
                      })}
                      {fixed && data.isTrainer ? <Text style={[s.td, s.cell, s.teil]}>{p.teilnahme === 'zugesagt' ? t('teilIn')
                        : p.teilnahme === 'warteliste' ? t('teilWait') : p.teilnahme === 'abgesagt' ? t('teilOut') : ''}</Text> : null}
                    </View>
                  ))}
                </View>
              </ScrollView>
            </>
          ) : !data.isTrainer ? <Text style={s.hint}>{t('namesHidden')}</Text> : null}
        </ScrollView>
      ) : null}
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
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 },
  centerTxt: { color: C.textMuted, fontSize: 15, textAlign: 'center' },
  content: { padding: 16, paddingBottom: 48, gap: 10 },
  note: { fontSize: 14, color: C.white, lineHeight: 20 },
  meta: { fontSize: 12, color: C.textMuted },
  fixedCard: { borderRadius: 18, borderWidth: 1, borderColor: `${C.accent}55`, backgroundColor: `${C.accent}14`, padding: 14, gap: 3 },
  fixedHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  fixedTitle: { fontSize: 17, color: C.white, fontWeight: '900' },
  pill: { fontSize: 11, color: C.accent, fontWeight: '800', borderWidth: 1, borderColor: `${C.accent}66`, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, overflow: 'hidden' },
  fixedDate: { fontSize: 22, color: C.white, fontWeight: '900', marginTop: 6 },
  fixedSub: { fontSize: 13, color: C.muted },
  actions: { gap: 8 },
  hint: { fontSize: 12, color: C.textMuted, lineHeight: 18 },
  date: { backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.border, padding: 12, gap: 10 },
  dateBest: { borderColor: `${C.accent}88`, backgroundColor: `${C.accent}0F` },
  crown: { fontSize: 11, color: C.accent, fontWeight: '900', letterSpacing: 0.6, textTransform: 'uppercase' },
  share: { height: 5, borderRadius: 3, backgroundColor: C.cardAlt, overflow: 'hidden' },
  shareFill: { height: 5, borderRadius: 3, backgroundColor: C.accent },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dateTitle: { fontSize: 15, color: C.white, fontWeight: '800' },
  dateSub: { fontSize: 12, color: C.textMuted, marginTop: 2 },
  counts: { fontSize: 13, fontWeight: '800' },
  answerRow: { flexDirection: 'row', gap: 8 },
  answer: { flex: 1, minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: C.cardAlt, alignItems: 'center', justifyContent: 'center' },
  answerTxt: { fontSize: 14, color: C.muted, fontWeight: '800' },
  fixBtn: { minHeight: 40, borderRadius: 12, borderWidth: 1, borderColor: `${C.accent}66`, alignItems: 'center', justifyContent: 'center' },
  fixTxt: { fontSize: 13, color: C.accent, fontWeight: '800' },
  summary: { backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: `${C.accent}55`, padding: 10, gap: 2 },
  summaryTxt: { fontSize: 13, color: C.white, fontWeight: '800' },
  summarySub: { fontSize: 12, color: C.textMuted },
  warn: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.warningDim, borderRadius: 12, padding: 10 },
  warnTxt: { flex: 1, fontSize: 12.5, color: C.warning },
  warnBtn: { fontSize: 13, color: C.warning, fontWeight: '900', paddingHorizontal: 6, paddingVertical: 6 },
  seg: { gap: 6, paddingVertical: 2 },
  segItem: { minHeight: 36, paddingHorizontal: 12, borderRadius: 10, backgroundColor: C.cardAlt, justifyContent: 'center', maxWidth: 180 },
  segOn: { backgroundColor: C.accent },
  segTxt: { fontSize: 12.5, color: C.muted, fontWeight: '700' },
  segTxtOn: { color: C.accentText },
  table: { backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.border, paddingHorizontal: 10, paddingVertical: 4 },
  tr: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: C.border, minHeight: 34 },
  th: { fontSize: 11, color: C.textMuted, fontWeight: '700', textAlign: 'center' },
  td: { fontSize: 13, color: C.white, textAlign: 'center' },
  nameCol: { width: 120, textAlign: 'left' },
  cell: { width: 72 },
  teil: { fontSize: 11, color: C.muted, fontWeight: '700' },
});
