import { useEffect, useMemo, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { formatDate } from '@/i18n/format';
import { useSession } from '@/hooks/useSession';
import { getCurrentStoreSubscription } from '@/lib/purchases';
import { headline, parseUnlockedParams, targetBelowInStack, unlockedView, type ActionKey, type StackRouteLike, type UnlockedView } from './model';
import { markMemberWelcomeSeen } from './memberWelcome';
import { useUnlockedT, type UnlockedKey } from './i18n';
import { useClubGuideT } from '@/features/club-hub/guideI18n';

// Seite «Was du jetzt tun kannst» (Mockup 10.12.2026). Zeigt nur, was ein bereits
// bestätigter Kauf bzw. Beitritt bedeutet, und führt zu den passenden Stellen.
// Schaltet nichts frei, ändert keine Daten.

export const COMPUTER_PLANNER_URL = 'https://planer.anyvo.app';

const ACTION_SUB: Partial<Record<ActionKey, UnlockedKey | 'url'>> = { actInvite: 'actInviteSub', actComputer: 'url' };

export default function UnlockedScreen() {
  const raw = useLocalSearchParams();
  const router = useRouter();
  const navigation = useNavigation();
  const t = useUnlockedT();
  const tg = useClubGuideT();
  const { session } = useSession();
  const uid = session?.user.id ?? null;
  const params = useMemo(() => parseUnlockedParams(raw), [raw]);
  const view: UnlockedView = useMemo(() => unlockedView(params), [params]);
  const [ownActive, setOwnActive] = useState(false);

  // Hinweis «eigenes Active läuft weiter» nur, wenn der Store ein persönliches Active meldet.
  useEffect(() => {
    if (!view.canWarnOwnActive || !uid) return;
    let alive = true;
    void getCurrentStoreSubscription(uid)
      .then(r => { if (alive) setOwnActive(r.ok && (r.plan === 'active' || r.plan === 'founder_active')); })
      .catch(() => {});
    return () => { alive = false; };
  }, [view.canWarnOwnActive, uid]);

  // Mitglied-Willkommen: erst jetzt, wo die Seite wirklich angezeigt wird, als gesehen merken.
  useEffect(() => {
    if (view.kind === 'member' && uid && params.groupId) void markMemberWelcomeSeen(uid, params.groupId);
  }, [view.kind, uid, params.groupId]);

  // Liegt das Ziel schon unter dieser Seite (z. B. die Gruppe, aus der die Willkommensseite bzw. der
  // Stufenwechsel kam), dorthin zurück statt es doppelt zu öffnen; sonst diese Seite ersetzen.
  // So führt «Zurück» danach weder auf dieselbe Seite noch zur Kaufbestätigung.
  const go = (route: { pathname: string; params?: Record<string, string> }) => {
    const state = navigation.getState() as { index: number; routes: StackRouteLike[] } | undefined;
    if (targetBelowInStack(state, route)) router.dismissTo(route as never);
    else router.replace(route as never);
  };

  const head = headline(params, t, ms => formatDate(new Date(ms)));
  const leave = () => {
    if (view.done) go(view.done);
    else if (router.canGoBack()) router.back();
    else router.replace('/(tabs)/home' as never);
  };
  const open = (key: ActionKey) => {
    const action = view.actions.find(a => a.key === key);
    if (!action) return;
    if (!action.route) { void Linking.openURL(COMPUTER_PLANNER_URL).catch(() => {}); return; }
    go(action.route);
  };
  const doneLabel = view.kind === 'club' ? t('toHub') : view.kind === 'trainer' ? t('toDashboard') : view.kind === 'member' ? t('letsGo') : t('done');
  const footer = view.kind === 'club' ? t('manageClub') : view.kind === 'member' ? null : t('manageProfile');

  let includedText: string | null = null;
  if (view.activeIncluded) {
    if (view.kind === 'trainer') includedText = t('includedTrainer');
    else if (view.kind === 'member') includedText = t('includedMember');
    else includedText = params.seats ? t('includedClub', { n: params.seats }) : t('includedClubNoSeats');
  }

  return (
    <View style={s.root}>
      <SafeAreaView style={s.root} edges={['top', 'bottom']}>
        <ScrollView contentContainerStyle={s.scroll} testID="abo-unlocked">
          <View style={s.top} accessibilityLiveRegion="polite">
            <View style={s.check}><Ionicons name={view.kind === 'member' ? 'star' : 'checkmark'} size={34} color="#000" accessible={false} /></View>
            <Text style={s.title} accessibilityRole="header">{head.title}</Text>
            {head.sub ? <Text style={s.sub}>{head.sub}</Text> : null}
          </View>

          {view.kind === 'member' || view.kind === 'active' ? (
            <View style={[s.box, s.hi]}>
              <Text style={s.boxTitle}>{t('featuresTitle')}</Text>
              {view.features.map(f => <Text key={f} style={s.li}><Text style={s.tick}>✓ </Text>{t(f)}</Text>)}
              {includedText ? <Text style={[s.body, { marginTop: 6 }]}>{includedText}</Text> : null}
            </View>
          ) : null}

          {view.kind === 'trainer' || view.kind === 'club' ? (
            includedText ? (
              <View style={[s.box, s.hi]} testID="abo-unlocked-included">
                <Text style={s.boxTitle}>{t('includedTitle')}</Text>
                <Text style={s.body}>{includedText}</Text>
              </View>
            ) : (
              <View style={s.box}><Text style={s.body}>{t('clubRights')}</Text></View>
            )
          ) : null}

          {view.kind === 'trainer' ? (
            <View style={s.box}>
              <Text style={s.boxTitle}>{t('featuresTrainer')}</Text>
              {view.features.map(f => <Text key={f} style={s.li}><Text style={s.tick}>✓ </Text>{t(f)}</Text>)}
            </View>
          ) : null}

          {ownActive ? (
            <View style={s.box} testID="abo-unlocked-own-active">
              <Text style={[s.body, { color: C.trackWarning }]}>{t(view.kind === 'member' ? 'ownActiveMember' : 'ownActiveClub')}</Text>
            </View>
          ) : null}

          {view.actions.length ? <Text style={s.section}>{t(view.kind === 'active' ? 'startNow' : 'startHow')}</Text> : null}
          {view.actions.map((a, i) => {
            const subKey = ACTION_SUB[a.key];
            const sub = subKey === 'url' ? COMPUTER_PLANNER_URL.replace('https://', '') : subKey ? t(subKey) : null;
            return (
              <TouchableOpacity key={a.key} style={s.act} onPress={() => open(a.key)} accessibilityRole="button"
                accessibilityLabel={sub ? `${t(a.key)}. ${sub}` : t(a.key)} testID={`abo-unlocked-${a.key}`}>
                <View style={s.num}><Text style={s.numText}>{i + 1}</Text></View>
                <View style={{ flex: 1 }}>
                  <Text style={s.actText}>{t(a.key)}</Text>
                  {sub ? <Text style={s.actSub}>{sub}</Text> : null}
                </View>
                <Ionicons name="chevron-forward" size={18} color={C.trackPrimary} accessible={false} />
              </TouchableOpacity>
            );
          })}
          {view.kind === 'club' || view.kind === 'member' ? (
            <TouchableOpacity style={s.guide} onPress={() => router.push('/club-guide' as never)} accessibilityRole="button" testID="abo-unlocked-guide">
              <Ionicons name="help-circle-outline" size={18} color={C.trackPrimary} accessible={false} />
              <Text style={s.guideText}>{tg('readAll')} ›</Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
        <View style={s.bottom}>
          <AnyvoButton label={doneLabel} onPress={leave} />
          {footer ? <Text style={s.footer}>{footer}</Text> : null}
        </View>
      </SafeAreaView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.trackBg },
  scroll: { padding: 16, gap: 10, paddingBottom: 24 },
  top: { alignItems: 'center', paddingTop: 16, paddingBottom: 6, gap: 6 },
  check: { width: 58, height: 58, borderRadius: 29, backgroundColor: C.trackPrimary, alignItems: 'center', justifyContent: 'center' },
  title: { color: C.trackText, fontSize: 24, fontWeight: '900', textAlign: 'center', marginTop: 6 },
  sub: { color: C.trackTextSec, fontSize: 13.5, textAlign: 'center' },
  box: { borderRadius: 18, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard, padding: 14, gap: 4 },
  hi: { borderWidth: 2, borderColor: C.trackPrimary, backgroundColor: '#03140f' },
  boxTitle: { color: C.trackText, fontSize: 15.5, fontWeight: '800', marginBottom: 2 },
  body: { color: C.trackTextSec, fontSize: 14, lineHeight: 20 },
  li: { color: C.trackText, fontSize: 14, lineHeight: 22 },
  tick: { color: C.trackPrimary, fontWeight: '900' },
  section: { color: C.trackTextSec, fontSize: 12.5, fontWeight: '800', letterSpacing: 0.6, marginTop: 8, marginLeft: 4 },
  act: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: C.trackBorder, borderRadius: 14, padding: 12, minHeight: 52 },
  num: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#0b3a30', alignItems: 'center', justifyContent: 'center' },
  numText: { color: C.trackPrimary, fontSize: 13, fontWeight: '800' },
  actText: { color: C.trackText, fontSize: 14.5, fontWeight: '700' },
  actSub: { color: C.trackTextSec, fontSize: 12 },
  guide: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44 },
  guideText: { color: C.trackPrimary, fontSize: 14, fontWeight: '800' },
  bottom: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8, gap: 8 },
  footer: { color: C.trackTextSec, fontSize: 12, textAlign: 'center' },
});
