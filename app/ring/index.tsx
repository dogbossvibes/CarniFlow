import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { formatDate, formatIsoDay } from '@/i18n/format';
import { useSession } from '@/hooks/useSession';
import { useDogs } from '@/hooks/useDogs';
import { haptic, tapHaptic } from '@/lib/haptics';
import { DogSwitchCard, NextFocusCard, SparteHero, useNextFocus } from '@/features/sparte-page/components';
import { listExamsForDog } from '@/features/exam-book/store';
import type { ExamResult } from '@/features/exam-book/model';
import { classById, classesFor, exerciseById, nameOf, type RingSport, type Rulebook } from '@/features/ring-sport/catalog';
import {
  RING_CATEGORY, RING_FOCUS_KEY, durationS, formatPoints, isComplete, promotionProgress, statsFor, totals,
  type RingMode,
} from '@/features/ring-sport/model';
import { beginRing, clearActiveRing, useActiveRing } from '@/features/ring-sport/activeSession';
import { listRingSessions, type RingSession } from '@/features/ring-sport/repository';
import { finishRing } from '@/features/ring-sport/finish';
import { DEFAULT_PREFS, chosenClass, loadPrefs, savePrefs, type RingPrefs } from '@/features/ring-sport/prefs';
import { useRingT } from '@/features/ring-sport/i18n';
import { Chip, HERO_COLOR, Header, StatRow, ringStyles as s } from '@/features/ring-sport/ui';

// Obedience- und Mondioring-Seite (wie Agility und Fährte): erst Hund, Klasse,
// «Fürs nächste Mal» und Stand sehen, dann bewusst «Training starten». Läuft ein
// Training, zeigt die Seite den Stand und führt zum Weiterbewerten oder Abschliessen.

const GROUPS = ['obedience', 'jumps', 'protection'] as const;

export default function RingSportScreen() {
  const params = useLocalSearchParams<{ sport?: string; dogId?: string }>();
  const sport: RingSport = params.sport === 'mondioring' ? 'mondioring' : 'obedience';
  const p = sport === 'obedience' ? 'ob' : 'mr';
  const t = useRingT();
  const { t: tc, locale } = useT();
  const router = useRouter();
  const { session } = useSession();
  const uid = session?.user?.id ?? null;
  const { dogs, loading: dogsLoading } = useDogs();
  const { active, loaded, error: activeError, retry } = useActiveRing(uid, sport);

  const [prefs, setPrefs] = useState<RingPrefs | null>(null);
  const [chosenDog, setChosenDog] = useState<string | null>(params.dogId ?? null);
  const [mode, setMode] = useState<RingMode>('exercises');
  const [groups, setGroups] = useState<string[]>(['obedience', 'jumps']);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [sessions, setSessions] = useState<RingSession[] | null>(null);
  const [exams, setExams] = useState<ExamResult[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const busy = useRef(false);
  const [finishing, setFinishing] = useState(false);

  useEffect(() => {
    if (!uid) return;
    let alive = true;
    void loadPrefs(uid).then(x => { if (alive) setPrefs(x); });
    return () => { alive = false; };
  }, [uid]);

  const dogId = active?.dogId ?? chosenDog ?? dogs[0]?.id ?? null;
  const dog = dogs.find(d => d.id === dogId) ?? null;
  const pr = prefs ?? DEFAULT_PREFS;
  const classId = active?.classId ?? chosenClass(pr, sport, dogId, sessions?.[0]?.data.classId);
  const cls = classById(classId)!;
  const classes = classesFor(sport, pr.rulebook);

  useFocusEffect(useCallback(() => {
    if (!uid || !dogId) return;
    let alive = true;
    setNow(Date.now());
    void listRingSessions(uid, sport, dogId).then(l => { if (alive) setSessions(l); }).catch(() => { if (alive) setSessions([]); });
    void listExamsForDog(uid, dogId).then(l => { if (alive) setExams(l); }).catch(() => {});
    return () => { alive = false; };
  }, [uid, dogId, sport]));

  const focus = useNextFocus(uid, dogId, RING_FOCUS_KEY[sport]);
  const stats = useMemo(() => statsFor((sessions ?? []).map(x => x.data), classId, now - 30 * 86400_000), [sessions, classId, now]);
  const promo = useMemo(() => promotionProgress(cls, exams), [cls, exams]);
  const nextCls = cls.promotion ? classById(cls.promotion.nextClassId) : null;

  const updatePrefs = (next: RingPrefs) => { setPrefs(next); if (uid) void savePrefs(uid, next); };
  const pickClass = (id: string) => { if (dogId) updatePrefs({ ...pr, classes: { ...pr.classes, [`${sport}:${dogId}`]: id } }); };
  const pickRulebook = (rb: Rulebook) => { updatePrefs({ ...pr, rulebook: rb }); setRulesOpen(false); };

  const start = async () => {
    if (!uid || !dogId || busy.current) return;
    busy.current = true;
    try {
      tapHaptic();
      const started = active ?? await beginRing(uid, {
        sport, rulebook: pr.rulebook, classId, mode, dogId, sessionId: Crypto.randomUUID(),
        groups: sport === 'mondioring' && mode === 'exercises' ? groups : [],
      });
      if (!started) { Alert.alert(tc('common.error'), t('loadError')); return; }
      router.push({ pathname: '/ring/score', params: { sport } } as never);
    } finally { busy.current = false; }
  };

  const finish = async () => {
    if (!uid || !active || busy.current) return;
    busy.current = true; setFinishing(true);
    try {
      const route = await finishRing(uid, active, t, locale);
      haptic.success();
      router.replace(route as never);
    } catch {
      haptic.error();
      Alert.alert(tc('common.error'), t('saveError'));
    } finally { busy.current = false; setFinishing(false); }
  };

  const discard = () => {
    if (!uid || !active) return;
    if (active.results.length === 0) { void clearActiveRing(uid, sport); return; }
    Alert.alert(t('discardTitle'), t('discardBody'), [
      { text: t('keep'), style: 'cancel' },
      { text: t('discard'), style: 'destructive', onPress: () => { void clearActiveRing(uid, sport); } },
    ]);
  };

  const back = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/training' as never));
  const sourceLine = t('sourceLine', { name: cls.source.name, date: formatIsoDay(cls.source.validFrom, locale) });

  if (!uid || !loaded || dogsLoading || !prefs) {
    return <SafeAreaView style={s.safe}><ActivityIndicator style={{ marginTop: 80 }} color={C.accent} accessibilityLabel={tc('common.loading')} /></SafeAreaView>;
  }
  if (activeError) {
    return (
      <SafeAreaView style={s.safe}>
        <Header title={t(`${p}.title`)} onBack={back} backLabel={tc('common.back')} />
        <View style={s.content}>
          <Text style={s.body}>{t('loadError')}</Text>
          <TouchableOpacity accessibilityRole="button" style={[s.secondary, { marginTop: 16 }]} onPress={retry}><Text style={s.secondaryTxt}>{t('retry')}</Text></TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // ── Training läuft ─────────────────────────────────────────────────────────
  if (active) {
    const minutes = Math.max(0, Math.floor(durationS(active, now) / 60));
    const tot = totals(active);
    const old = now - Date.parse(active.startedAt) > 12 * 3600 * 1000;
    return (
      <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
        <Header title={t(`${p}.title`)} onBack={back} backLabel={tc('common.back')} />
        <ScrollView contentContainerStyle={s.content}>
          <Text style={s.eyebrow}>{t('activeEyebrow', { sport: t(`${p}.title`), dog: dog?.name ?? '—', min: minutes })}</Text>
          <Text style={s.h1} accessibilityRole="header">{active.results.length ? t('activeTitle', { count: active.results.length }) : t('activeNone')}</Text>
          {old && <View style={[s.card, { borderColor: C.warning }]}><Text style={s.body}>{t('oldTraining', { date: formatDate(new Date(active.startedAt), undefined, locale ?? 'de') })}</Text></View>}
          {active.results.length > 0 && (
            <View style={s.card} testID="ring-active-summary">
              {active.results.map(r => {
                const ex = exerciseById(cls, r.exerciseId);
                if (!ex) return null;
                return <StatRow key={r.exerciseId} label={nameOf(ex.name, locale)}
                  value={`${formatPoints(r.points, locale)} / ${ex.maxPoints}`} />;
              })}
              <StatRow label={nameOf(cls.label, locale)} value={`${formatPoints(tot.points, locale)} / ${isComplete(active) ? cls.maxTotal : tot.max}`} accent />
            </View>
          )}
          <TouchableOpacity accessibilityRole="button" testID="ring-continue" style={s.primary} onPress={start}>
            <Ionicons name="create-outline" size={18} color={C.accentText} />
            <Text style={s.primaryTxt}>{t('continue')}</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" testID="ring-finish" style={s.secondary} onPress={finish} disabled={finishing}>
            {finishing ? <ActivityIndicator color={C.white} /> : <Text style={s.secondaryTxt}>{t('finish')}</Text>}
          </TouchableOpacity>
          <Text style={s.hint}>{t('finishHint')}</Text>
          <TouchableOpacity accessibilityRole="button" style={s.linkBtn} onPress={discard}>
            <Text style={[s.link, { color: C.textMuted }]}>{t('discardTraining')}</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ── Sparten-Seite beim Öffnen ──────────────────────────────────────────────
  const weakestEx = stats.weakest ? exerciseById(cls, stats.weakest.exerciseId) : null;
  const weakestValue = weakestEx
    ? sport === 'obedience' && stats.weakest!.avgGrade != null
      ? `${nameOf(weakestEx.name, locale)} · Ø ${formatPoints(stats.weakest!.avgGrade, locale)}`
      : nameOf(weakestEx.name, locale)
    : '–';
  const mockLabel = sport === 'obedience' ? t('mode.mock', { cls: nameOf(cls.label, locale) }) : t('mr.mode.mock');

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <Header title="" onBack={back} backLabel={tc('common.back')} help />
      <ScrollView contentContainerStyle={s.content}>
        <SparteHero title={t(`${p}.title`)} subtitle={t(`${p}.subtitle`)} color={HERO_COLOR[sport]} />

        {dogs.length === 0 ? (
          <View style={s.card}><Text style={s.body}>{t('noDog')}</Text></View>
        ) : (
          <>
            <DogSwitchCard dogs={dogs} dogId={dogId} changeLabel={t('changeDog')} onChange={id => { setChosenDog(id); setSessions(null); setExams([]); }} />

            {sport === 'obedience' ? (
              <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: rulesOpen }} onPress={() => setRulesOpen(v => !v)}>
                <Text style={s.small}>{t('ob.classLabel', { rulebook: t(`rulebook.${pr.rulebook}`) })} ›</Text>
              </TouchableOpacity>
            ) : <Text style={s.small}>{t('mr.classLabel')}</Text>}
            {rulesOpen && (
              <View style={s.card} testID="ring-rulebook">
                <Text style={[s.body, { fontWeight: '800', marginBottom: 6 }]}>{t('rulebookTitle')}</Text>
                <View style={s.chips}>
                  {(['ch', 'vdh', 'fci'] as const).map(rb => (
                    <Chip key={rb} label={t(`rulebook.${rb}`)} on={pr.rulebook === rb} onPress={() => pickRulebook(rb)} />
                  ))}
                </View>
                <Text style={s.muted}>{t('rulebookHint')}</Text>
              </View>
            )}
            <View style={s.chips} testID="ring-classes">
              {classes.map(c => (
                <Chip key={c.id} label={sport === 'mondioring' ? `${nameOf(c.label, locale)} · ${c.maxTotal}` : nameOf(c.label, locale)}
                  on={c.id === classId} onPress={() => pickClass(c.id)} testID={`ring-class-${c.id}`} />
              ))}
            </View>

            <NextFocusCard focus={focus} title={date => t('focusTitle', { date })} />

            <View style={s.card} testID="ring-stats">
              {sessions == null ? <ActivityIndicator color={C.accent} /> : (
                <>
                  {stats.scored === 0 && !stats.lastMock ? <Text style={s.muted}>{t('noScoresYet')}</Text> : (
                    <>
                      {stats.lastMock && (
                        <StatRow label={t('lastMock')} value={`${formatPoints(stats.lastMock.points, locale)} / ${stats.lastMock.max}`} />
                      )}
                      {stats.lastMock && cls.grades.length > 0 && (
                        <StatRow label={t('qualification')} value={gradeLabel(cls, stats.lastMock.points, t)} accent={!!cls.grades.find(x => stats.lastMock!.points >= x.min)} />
                      )}
                      {stats.weakest && <StatRow label={t(`${p}.weakest`)} value={weakestValue} />}
                      {stats.topTag && <StatRow label={t('topTag')} value={t(`tag.${stats.topTag.tag}`)} />}
                    </>
                  )}
                  {promo && nextCls && (
                    <StatRow label={t('promotion', { cls: nameOf(nextCls.label, locale) })}
                      value={promo.have >= promo.need ? t('promotionDone') : t('promotionValue', { have: promo.have, need: promo.need, min: promo.minPoints })}
                      accent={promo.have >= promo.need} warn={promo.have > 0 && promo.have < promo.need} />
                  )}
                  {promo && nextCls && <Text style={[s.muted, { fontSize: 12 }]}>{t('promotionHint')}</Text>}
                  {(sessions ?? []).length > 0 && (
                    <TouchableOpacity accessibilityRole="button" style={s.linkBtn} onPress={() => router.push({ pathname: '/ring/progress', params: { sport, dogId: dogId ?? '' } } as never)}>
                      <Text style={s.link}>{t('progressLink')} ›</Text>
                    </TouchableOpacity>
                  )}
                </>
              )}
            </View>

            <Text style={s.small}>{t('whatToday')}</Text>
            <View style={s.chips} testID="ring-modes">
              {sport === 'obedience' ? (
                <>
                  <Chip label={t('mode.exercises')} on={mode === 'exercises'} onPress={() => setMode('exercises')} />
                  <Chip label={mockLabel} on={mode === 'mock'} onPress={() => setMode('mock')} />
                </>
              ) : (
                <>
                  {GROUPS.map(g => (
                    <Chip key={g} role="checkbox" label={t(`group.${g}`)} on={mode === 'exercises' && groups.includes(g)}
                      onPress={() => {
                        setMode('exercises');
                        setGroups(prev => {
                          const base = mode === 'mock' ? [] : prev;
                          const next = base.includes(g) ? base.filter(x => x !== g) : [...base, g];
                          return next.length ? next : [g];
                        });
                      }} />
                  ))}
                  <Chip label={mockLabel} on={mode === 'mock'} onPress={() => setMode('mock')} />
                </>
              )}
            </View>
            <TouchableOpacity accessibilityRole="button" testID="ring-start" style={s.primary} onPress={start} disabled={!dogId}>
              <Ionicons name="play" size={18} color={C.accentText} />
              <Text style={s.primaryTxt}>{t('start')}</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" style={s.secondary} onPress={() => router.push({ pathname: '/unit/timer', params: {
              ...(dog ? { dogId: dog.id, dogName: dog.name } : {}), discipline: RING_CATEGORY[sport],
            } } as never)}>
              <Text style={s.secondaryTxt}>{t('onlyTimer')}</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" style={s.linkBtn} onPress={() => router.push({ pathname: '/unit/document', params: {
              ...(dog ? { dogId: dog.id } : {}), discipline: RING_CATEGORY[sport],
            } } as never)}>
              <Text style={s.link}>{t('addLater')}</Text>
            </TouchableOpacity>
            <Text style={s.source}>{sourceLine}</Text>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function gradeLabel(cls: NonNullable<ReturnType<typeof classById>>, points: number, t: (k: string) => string): string {
  const g = cls.grades.find(x => points >= x.min);
  return g ? t(`grade.${g.key}`) : t('grade.none');
}
