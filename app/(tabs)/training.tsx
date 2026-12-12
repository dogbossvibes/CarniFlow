import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTabScrollToTop } from '@/hooks/useTabScrollToTop';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import { ContinueTrainingSection } from '@/components/training/ContinueTrainingSection';
import { SpartenList } from '@/components/training/SpartenList';
import { useTabContentBottomInset } from '@/hooks/useTabContentBottomInset';
import { useWideLayout } from '@/hooks/useWideLayout';


// Training-Hub: fokussiert auf Timer + Fährten-Tool (+ nachträglich
// dokumentieren). Der vollständige Verlauf (/unit/history) wurde app-weit
// entfernt — Verlauf gibt es nur noch als Mini-Vorschau auf Home.
export default function TrainingScreen() {
  const router = useRouter();
  const scrollRef = useTabScrollToTop();
  const bottomInset = useTabContentBottomInset();
  const { t } = useT();
  // Während eine Sparte am Griff gezogen wird, darf die Seite nicht scrollen.
  const [scrollEnabled, setScrollEnabled] = useState(true);
  // Breiter Bildschirm (Falthandy offen, iPhone Duo innen, Tablet): Starten/Dokumentieren
  // links, Sparten rechts. Handy: eine Spalte wie bisher (Wrapper ohne eigenen Stil).
  const { wide } = useWideLayout();

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <ScrollView ref={scrollRef} scrollEnabled={scrollEnabled} style={s.scroll} contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        <View style={s.header}>
          <View>
            <Text style={s.eyebrow}>ANYVO</Text>
            <Text style={s.title}>{t('training.title')}</Text>
          </View>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('training.stats')} style={s.iconBtn} onPress={() => router.push('/unit/stats')} activeOpacity={0.7}>
            <Ionicons name="stats-chart-outline" size={20} color={C.white} />
          </TouchableOpacity>
        </View>

        <View style={wide ? s.spalten : undefined}>
        <View style={wide ? s.spalte : undefined}>
        {/* T-184 Etappe 2: Weitermachen (nur lesend) */}
        <ContinueTrainingSection />

        <AnimatedPressable accessibilityRole="button" accessibilityLabel={t('training.startTimer')} style={s.heroWrap} scale={0.98} onPress={() => router.push('/unit/timer')}>
          <View style={s.heroHeading}>
            <Ionicons name="stopwatch-outline" size={36} color={C.accent} />
            <View style={s.flex}>
              <Text style={s.heroTitle}>{t('training.start')}</Text>
              <Text style={s.docSub}>{t('training.timerHint')}</Text>
            </View>
          </View>
          <View style={s.heroBtn}>
            <Ionicons name="play" size={18} color={C.accentText} />
            <Text style={s.heroBtnTxt}>{t('training.startTimer')}</Text>
          </View>
        </AnimatedPressable>

        {/* Nachträglich dokumentieren */}
        <AnimatedPressable accessibilityRole="button" style={s.docBtn} scale={0.98} onPress={() => router.push('/unit/document')}>
          <View style={s.actionIcon}><Ionicons name="create-outline" size={28} color={C.accent} /></View>
          <View style={s.flex}>
            <Text style={s.docTitel}>{t('training.document')}</Text>
            <Text style={s.docSub}>{t('training.documentSub')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={C.muted} />
        </AnimatedPressable>

        {/* Trainingstagebuch */}
        <AnimatedPressable accessibilityRole="button" style={[s.faehrteCard, { marginBottom: 12 }]} scale={0.98} onPress={() => router.push('/training-journal')}>
          <View style={[s.actionIcon, { backgroundColor: `${C.accent}1A` }]}>
            <Ionicons name="book-outline" size={28} color={C.accent} />
          </View>
          <View style={s.flex}>
            <Text style={s.docTitel}>{t('training.journal')}</Text>
            <Text style={s.docSub}>{t('training.journalSub')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={C.muted} />
        </AnimatedPressable>

        </View>
        <View style={wide ? s.spalte : undefined}>
        {/* Sparten (Fährte, Mantrailing und Profil-Sparten) als farbige Liste mit
            Griff zum Umsortieren – ersetzt die früheren Einzelkarten Fährten/Mantrailing. */}
        <SpartenList onDragChange={d => setScrollEnabled(!d)} />
        </View>
        </View>

        <View style={{ height: bottomInset }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe:    { flex: 1, backgroundColor: C.bg },
  scroll:  { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 8 },
  spalten: { flexDirection: 'row', alignItems: 'flex-start', gap: 20 },
  spalte:  { flex: 1, minWidth: 0 },

  header:  { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 6, paddingBottom: 16 },
  eyebrow: { fontSize: 9, color: C.muted, fontWeight: '700', letterSpacing: 2, marginBottom: 2 },
  title:   { fontSize: 26, color: C.white, fontWeight: '900', letterSpacing: -0.5 },
  iconBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },

  heroWrap: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 24, padding: 18, marginBottom: 12, gap: 18 },
  heroHeading: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  heroTitle: { fontSize: 21, color: C.white, fontWeight: '800' },
  heroBtn: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: C.accent, borderRadius: 16, padding: 12 },
  heroBtnTxt: { fontSize: 16, color: C.accentText, fontWeight: '800' },

  docBtn:    { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.border, paddingHorizontal: 16, paddingVertical: 16, marginBottom: 12 },
  faehrteCard:{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.border, paddingHorizontal: 16, paddingVertical: 16 },
  flex:      { flex: 1 },
  docTitel:  { fontSize: 17, color: C.white, fontWeight: '700' },
  docSub:    { fontSize: 14, lineHeight: 20, color: C.muted, fontWeight: '500', marginTop: 2 },

  actionIcon: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
