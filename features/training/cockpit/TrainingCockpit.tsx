import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { disciplineColor } from '@/constants/disciplines';
import { useT } from '@/i18n';
import { formatDate } from '@/i18n/format';
import { useDogs } from '@/hooks/useDogs';
import { useSession } from '@/hooks/useSession';
import { useCustomCategories } from '@/hooks/useCustomCategories';
import { useTrainingFeed } from '@/hooks/useTrainingFeed';
import { useServerTrainingFocuses } from '@/components/training/ServerTrainingFocusList';
import { SparteBadge, sparteKeyVonLabel } from '@/components/training/SparteBadge';
import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import { tapHaptic } from '@/lib/haptics';
import { KIND_COLORS, MultiRing } from '@/features/gassi/GassiHomeCard';
import { useGassiWeek } from '@/features/gassi/useGassiWeek';
import type { FeedItem } from '@/services/trainingFeed';
import { ASSESSMENT_KEY, useCockpitT } from './i18n';
import { dayKind, disciplineLabelForKey, dogHistory, nextFocusFor, trainingWeek } from './model';

// Trainings-Cockpit im Training-Tab (Trainingsdoku 14.12.2026):
// Hund wählen → «Bereit für euer Training?» → Mein nächster Fokus → Trainingsring →
// chronologischer Verlauf. Nur lesend; gespeichert wird weiterhin ausschliesslich in
// der Erfassung (/unit/document). Alle Werte stammen aus gespeicherten Daten.

const dogKey = (owner: string) => `training_cockpit_dog_v1:${encodeURIComponent(owner)}`;

export function TrainingCockpit() {
  const router = useRouter();
  const { t, locale } = useT();
  const tc = useCockpitT();
  const { session } = useSession();
  const owner = session?.user.id ?? null;
  const { dogs, loading: dogsLoading, error: dogsError, refresh: refreshDogs } = useDogs();
  const { categories } = useCustomCategories();

  // Gewählter Hund: zuletzt gewählter (pro Konto auf dem Gerät), sonst der erste.
  const [chosen, setChosen] = useState<{ owner: string | null; id: string | null }>({ owner: null, id: null });
  useEffect(() => {
    if (!owner) return;
    let alive = true;
    AsyncStorage.getItem(dogKey(owner)).then(id => { if (alive) setChosen(c => (c.owner === owner ? c : { owner, id })); }).catch(() => {});
    return () => { alive = false; };
  }, [owner]);
  const stored = chosen.owner === owner ? chosen.id : null;
  const dog = dogs.find(d => d.id === stored) ?? dogs[0] ?? null;
  const dogId = dog?.id ?? null;
  const pickDog = (id: string) => {
    if (!owner || id === dogId) return;
    tapHaptic();
    setChosen({ owner, id });
    void AsyncStorage.setItem(dogKey(owner), id).catch(() => {});
  };

  // Gleiche Datenquelle wie das Trainingsjournal (inkl. nur lokal gespeicherter Fährten).
  const { feed, loading: feedLoading, error: feedError, refresh } = useTrainingFeed(undefined, { includeLocalPending: true });
  const [focusRevision, setFocusRevision] = useState(0);
  const focuses = useServerTrainingFocuses(dogId ? owner : undefined, dogId ?? undefined, undefined, focusRevision);
  const week = useGassiWeek(owner);
  // Zeitpunkt beim Öffnen des Tabs (Wochengrenzen), nicht bei jedem Rendern neu.
  const [now, setNow] = useState(() => Date.now());
  useFocusEffect(useCallback(() => { setNow(Date.now()); setFocusRevision(v => v + 1); }, []));

  const customLabels = useMemo(() => Object.fromEntries(categories.map(c => [`custom:${c.id}`, c.name])), [categories]);
  const history = useMemo(() => (dogId ? dogHistory(feed, dogId) : { rows: [], total: 0 }), [feed, dogId]);
  const next = owner && dogId ? nextFocusFor(focuses.rows, owner, dogId) : { focus: null, more: 0 };
  const ring = dogId ? trainingWeek(feed, dogId, week.goals[dogId]?.training, now) : null;
  const fullDate = (iso: string) =>
    formatDate(new Date(`${iso.slice(0, 10)}T12:00:00`), { day: 'numeric', month: 'short', year: 'numeric' }, locale ?? 'de');
  // «Heute»/«Gestern» nur in der Verlaufsliste; in Sätzen wie «Notiert am …» passt nur ein Datum.
  const day = (iso: string) => {
    const kind = dayKind(iso, new Date(now));
    return kind === 'today' ? tc('today') : kind === 'yesterday' ? tc('yesterday') : fullDate(iso);
  };
  const openItem = (it: FeedItem) => {
    if (it.source === 'unit') router.push({ pathname: '/unit/detail', params: { id: it.id } });
    else if (it.source === 'track') router.push(`/track/${it.id}` as never);
    else if (it.sessionType === 'zughund') router.push(`/zughund/${it.id}` as never);
    else if (it.sessionType === 'gassi') router.push(`/gassi/${encodeURIComponent(it.id)}` as never);
    else router.push(`/training/${it.id}` as never);
  };

  // Hunde nicht ladbar (z. B. ohne Netz): nicht «Lege zuerst einen Hund an» zeigen.
  if (!dogsLoading && !dogs.length && dogsError) {
    return (
      <View style={s.card}>
        <Text style={s.title} accessibilityRole="header">{tc('readyTitle')}</Text>
        <Text style={s.muted}>{tc('dogsError')}</Text>
        <TouchableOpacity style={s.primary} accessibilityRole="button" onPress={() => { void refreshDogs?.(); }} testID="cockpit-dogs-retry">
          <Ionicons name="refresh" size={20} color={C.accentText} />
          <Text style={s.primaryTxt}>{t('common.retry')}</Text>
        </TouchableOpacity>
      </View>
    );
  }
  if (!dogsLoading && !dogs.length) {
    return (
      <View style={s.card}>
        <Text style={s.title} accessibilityRole="header">{tc('readyTitle')}</Text>
        <Text style={s.muted}>{tc('noDog')}</Text>
        <TouchableOpacity style={s.primary} accessibilityRole="button" onPress={() => router.push('/add-dog')}>
          <Ionicons name="add" size={20} color={C.accentText} />
          <Text style={s.primaryTxt}>{tc('addDog')}</Text>
        </TouchableOpacity>
      </View>
    );
  }
  if (!dog) return <ActivityIndicator color={C.accent} accessibilityLabel={t('common.loading')} style={{ marginVertical: 20 }} />;

  const ringValue = !ring ? '' : ring.state === 'goal' ? tc('ringOf', { done: ring.done, target: ring.target! })
    : ring.done === 0 ? tc('ringCountZero') : ring.done === 1 ? tc('ringCountOne') : tc('ringCount', { count: ring.done });
  const focusDiscipline = next.focus ? disciplineLabelForKey(next.focus.discipline_key, customLabels, feed) : null;

  return (
    <View>
      {/* Hund wählen */}
      <View style={s.chips} accessibilityRole="radiogroup" accessibilityLabel={tc('chooseDog')}>
        {dogs.map(d => {
          const on = d.id === dogId;
          const initial = Array.from(d.name.trim())[0]?.toUpperCase() ?? '?';
          return (
            <TouchableOpacity key={d.id} style={[s.chip, on && s.chipOn]} onPress={() => pickDog(d.id)}
              accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={tc('dogA11y', { name: d.name })}>
              <View style={[s.avatar, on && s.avatarOn]}><Text style={[s.avatarTxt, on && s.avatarTxtOn]}>{initial}</Text></View>
              <Text style={[s.chipName, on && s.chipNameOn]}>{d.name}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Bereit für euer Training? */}
      <View style={s.card}>
        <Text style={s.title} accessibilityRole="header">{tc('readyTitle')}</Text>
        <Text style={s.muted}>{tc('readyText', { name: dog.name })}</Text>
        <AnimatedPressable style={s.primary} scale={0.98} accessibilityRole="button" accessibilityLabel={tc('captureA11y', { name: dog.name })}
          onPress={() => router.push({ pathname: '/unit/document', params: { dogId: dog.id } })}>
          <Ionicons name="create-outline" size={20} color={C.accentText} />
          <Text style={s.primaryTxt}>{tc('capture')}</Text>
        </AnimatedPressable>
        <TouchableOpacity style={s.secondary} accessibilityRole="button" onPress={() => router.push('/unit/timer')}>
          <Ionicons name="stopwatch-outline" size={20} color={C.accent} />
          <Text style={s.secondaryTxt}>{tc('timer')}</Text>
        </TouchableOpacity>
      </View>

      {/* Mein nächster Fokus: nur eine tatsächlich gespeicherte Notiz «Für das nächste Mal» */}
      <View style={s.card}>
        <View style={s.head}>
          <Ionicons name="flag-outline" size={20} color={C.accent} />
          <Text style={[s.h2, s.flex]} accessibilityRole="header">{tc('focusTitle')}</Text>
        </View>
        {focuses.loading && !next.focus ? <ActivityIndicator color={C.accent} accessibilityLabel={t('common.loading')} />
          : focuses.error && !next.focus ? (
            <TouchableOpacity style={s.row} accessibilityRole="button" onPress={() => setFocusRevision(v => v + 1)}>
              <Text style={s.muted}>{tc('focusError')}</Text>
            </TouchableOpacity>
          ) : next.focus ? (
            <>
              <Text style={s.focusText}>{next.focus.text}</Text>
              <Text style={s.muted}>{[next.focus.exercise_name_snapshot, focusDiscipline ?? (next.focus.exercise_name_snapshot ? null : tc('focusSession'))]
                .filter(Boolean).join(' · ')}</Text>
              <Text style={s.muted}>{tc('focusFrom', { date: fullDate(next.focus.source_date_snapshot) })}
                {next.focus.status === 'practice' ? ` · ${tc('focusPractice')}` : ''}</Text>
              {next.focus.source_unit_id && (
                <TouchableOpacity style={s.link} accessibilityRole="button"
                  onPress={() => router.push({ pathname: '/unit/detail', params: { id: next.focus!.source_unit_id! } })}>
                  <Text style={s.linkTxt}>{tc('focusOpenSource', { date: fullDate(next.focus.source_date_snapshot) })}</Text>
                </TouchableOpacity>
              )}
              {next.more > 0 && (
                <TouchableOpacity style={s.link} accessibilityRole="button" onPress={() => router.push({ pathname: '/unit/progress', params: { dogId: dog.id } })}>
                  <Text style={s.linkTxt}>{next.more === 1 ? tc('focusMoreOne') : tc('focusMore', { count: next.more })}</Text>
                </TouchableOpacity>
              )}
            </>
          ) : <Text style={s.muted}>{tc('focusEmpty', { name: dog.name })}</Text>}
      </View>

      {/* Trainingsring: echte Einheiten dieser Woche; Ziel nur, wenn gespeichert */}
      {ring && (
        <View style={s.card}>
          <View style={s.ringRow} accessible accessibilityLabel={tc('ringA11y', { name: dog.name, value: ringValue })}>
            <View style={s.ringBox}>
              <MultiRing rings={[{ kind: 'training', ratio: ring.ratio }]} size={76} stroke={8} />
              <Text style={s.ringNumber}>{ring.done}</Text>
            </View>
            <View style={s.flex}>
              <Text style={s.h2}>{tc('ringTitle')}</Text>
              <Text style={s.ringValue}>{ringValue}</Text>
              <Text style={s.muted}>{ring.state === 'goal' ? tc('ringGoalHint', { name: dog.name }) : ring.state === 'off' ? tc('ringOff') : tc('ringNoGoal')}</Text>
            </View>
          </View>
          <TouchableOpacity style={s.link} accessibilityRole="button" onPress={() => router.push(`/gassi/goal/${dog.id}` as never)}>
            <Text style={s.linkTxt}>{ring.state === 'goal' ? tc('ringEditGoal') : tc('ringSetGoal')}</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Chronologischer Verlauf direkt im Cockpit */}
      <View style={s.card}>
        <Text style={s.h2} accessibilityRole="header">{tc('historyTitle')}</Text>
        {feedLoading && !history.rows.length ? <ActivityIndicator color={C.accent} accessibilityLabel={t('common.loading')} />
          : feedError && !history.rows.length ? (
            <TouchableOpacity style={s.row} accessibilityRole="button" onPress={() => void refresh()}>
              <Text style={s.muted}>{tc('historyError')}</Text>
            </TouchableOpacity>
          ) : !history.rows.length ? <Text style={s.muted}>{tc('historyEmpty', { name: dog.name })}</Text>
          : history.rows.map(row => {
            const label = row.disciplines[0];
            const badge = sparteKeyVonLabel(label);
            const date = day(row.item.session_date);
            return (
              <TouchableOpacity key={`${row.item.source}:${row.item.id}`} style={s.entry} accessibilityRole="button"
                accessibilityLabel={[tc('openA11y', { date }), row.disciplines.join(', '), row.exercises.join(', '), row.preview].filter(Boolean).join('. ')}
                onPress={() => openItem(row.item)}>
                {badge ? <SparteBadge sparteKey={badge} size={40} />
                  : <View style={[s.badgeDot, { backgroundColor: `${disciplineColor(label)}33`, borderColor: disciplineColor(label) }]} />}
                <View style={s.flex}>
                  <Text style={s.entryDate}>{date} · {row.disciplines.join(', ')}</Text>
                  {row.exercises.length > 0 && <Text style={s.entryTitle}>
                    {row.exercises.join(', ')}{row.moreExercises ? ` ${tc('historyMoreExercises', { count: row.moreExercises })}` : ''}
                  </Text>}
                  {row.assessment && <Text style={s.entryMeta}>{tc('assessmentShort')}: {tc(ASSESSMENT_KEY[row.assessment])}</Text>}
                  {row.preview && <Text style={s.entryPreview} numberOfLines={2}>{row.preview}</Text>}
                  {row.item.localOnly && <Text style={s.warning}>{tc('historyLocal')}</Text>}
                </View>
                <Ionicons name="chevron-forward" size={18} color={C.textMuted} />
              </TouchableOpacity>
            );
          })}
        {history.total > 0 && (
          <TouchableOpacity style={s.link} accessibilityRole="button" onPress={() => router.push({ pathname: '/training-journal', params: { dogId: dog.id } })}>
            <Text style={s.linkTxt}>{tc('allTrainings')}</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity style={s.link} accessibilityRole="button" onPress={() => router.push({ pathname: '/unit/progress', params: { dogId: dog.id } })}>
          <Text style={s.linkTxt}>{tc('progress')}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  card: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 24, padding: 18, marginBottom: 12, gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 21, color: C.white, fontWeight: '800' },
  h2: { fontSize: 17, color: C.white, fontWeight: '800' },
  muted: { fontSize: 14, lineHeight: 20, color: C.textMuted },
  row: { minHeight: 44, justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  chip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '100%', paddingVertical: 6, paddingLeft: 6, paddingRight: 14, borderRadius: 999, borderWidth: 1, borderColor: C.border, backgroundColor: C.card },
  chipOn: { borderColor: C.accent, backgroundColor: C.accentDim },
  avatar: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: C.cardAlt },
  avatarOn: { backgroundColor: C.accent },
  avatarTxt: { fontSize: 14, color: C.textMuted, fontWeight: '800' },
  avatarTxtOn: { color: C.accentText },
  chipName: { flexShrink: 1, fontSize: 15, color: C.textMuted, fontWeight: '700' },
  chipNameOn: { color: C.white },
  primary: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: C.accent, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12, marginTop: 4 },
  primaryTxt: { flexShrink: 1, fontSize: 16, color: C.accentText, fontWeight: '800', textAlign: 'center' },
  secondary: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 16, borderWidth: 1, borderColor: C.borderLight, paddingHorizontal: 16, paddingVertical: 10 },
  secondaryTxt: { flexShrink: 1, fontSize: 15, color: C.white, fontWeight: '700', textAlign: 'center' },
  focusText: { fontSize: 17, lineHeight: 24, color: C.white, fontWeight: '700' },
  link: { minHeight: 44, justifyContent: 'center' },
  linkTxt: { fontSize: 15, color: C.accent, fontWeight: '700' },
  ringRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  ringBox: { width: 76, height: 76, alignItems: 'center', justifyContent: 'center' },
  ringNumber: { fontSize: 22, color: KIND_COLORS.training, fontWeight: '900' },
  ringValue: { fontSize: 15, color: C.white, fontWeight: '700', marginTop: 2, marginBottom: 2 },
  entry: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 16, backgroundColor: C.cardAlt },
  badgeDot: { width: 40, height: 40, borderRadius: 20, borderWidth: 2 },
  entryDate: { fontSize: 13, color: C.textMuted, fontWeight: '700' },
  entryTitle: { fontSize: 15, color: C.white, fontWeight: '700', marginTop: 2 },
  entryMeta: { fontSize: 13, color: C.white, marginTop: 2 },
  entryPreview: { fontSize: 13, lineHeight: 18, color: C.textMuted, marginTop: 2 },
  warning: { fontSize: 13, color: C.warning, fontWeight: '600', marginTop: 2 },
});
