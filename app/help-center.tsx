import { GuidedTour } from '@/components/help/GuidedTour';
import { HelpSheet } from '@/components/help/HelpSheet';
import { C } from '@/constants/colors';
import {
  HELP_CATEGORY_LABEL_KEY,
  FIRST_TRACK_GUIDE_ALL,
  HELP_TOPIC_TITLE_KEY,
  guidedTourKeys,
  helpCategoryOrder,
  topicsByCategory,
  type HelpTopic,
} from '@/features/help/helpRegistry';
import { useT } from '@/i18n';
import { useClubGuideT } from '@/features/club-hub/guideI18n';
import { useRoleGuideT } from '@/features/help/roleGuide/roleGuideI18n';
import { resetHelpSeenDeferred } from '@/stores/helpSeen';
import { setAllGuideCardsVisible, useGuideCardsHidden } from '@/stores/guideCardsHidden';
import { useSession } from '@/hooks/useSession';
import { useDogLifestyle } from '@/stores/dogLifestyle';
import { useUndoToast } from '@/components/ui/UndoToast';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ScrollView, StyleSheet, Switch, Text,
  TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

// Zentrales Hilfe-Center: „ANYVO kennenlernen" + alle Help-Themen nach
// Kategorie (datengetrieben aus der Registry) + Reset. Kein Handbuch —
// jeder Eintrag öffnet eine kompakte Anleitung.
export default function HelpCenterScreen() {
  const router = useRouter();
  const { t } = useT();
  const tg = useClubGuideT();
  const tr = useRoleGuideT();
  const { session } = useSession();
  const guideCards = useGuideCardsHidden(session?.user.id);
  // Reihenfolge der Themen und Rundgang passend zur Wahl «Alltag» / «Hundesport».
  const { lifestyle } = useDogLifestyle(session?.user.id);
  const [topic, setTopic] = useState<HelpTopic | null>(null);
  const [tourOpen, setTourOpen] = useState(false);
  const [firstTrackOpen, setFirstTrackOpen] = useState(false);
  const showUndo = useUndoToast();

  const onReset = () => {
    // Sofort zurücksetzen, gespeichert wird erst nach der Rückgängig-Frist.
    const reset = resetHelpSeenDeferred();
    showUndo({ message: t('undo.helpReset'), onCommit: reset.commit, onUndo: reset.undo });
  };

  return (
    <SafeAreaView style={s.safe} edges={STACK_SCREEN_EDGES}>
      <View style={s.header}>
        <TouchableOpacity
          style={s.backBtn}
          onPress={() => router.back()}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('common.back')}
        >
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.headerSub}>{t('help.centerEyebrow')}</Text>
          <Text style={s.headerTitle}>{t('help.centerTitle')}</Text>
        </View>
      </View>

      <ScrollView style={s.scroll} contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        {/* ── ANYVO KENNENLERNEN ── */}
        <TouchableOpacity
          style={s.tourCard}
          onPress={() => setTourOpen(true)}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t('help.tourTitle')}
        >
          <View style={s.tourIcon}>
            <Ionicons name="compass-outline" size={22} color={C.accentText} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.tourTitle}>{t('help.tourTitle')}</Text>
            <Text style={s.tourSub}>{t('help.tourSub')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={C.accentText} />
        </TouchableOpacity>

        {/* ── ERSTE FÄHRTE (geführte Schritte, hier nur zum Nachlesen) ── */}
        <TouchableOpacity
          testID="help-first-track"
          style={s.guideCard}
          onPress={() => setFirstTrackOpen(true)}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t('help.firstGuideTitle')}
          accessibilityHint={t('help.firstGuideSub')}
        >
          <View style={s.guideIcon}>
            <Ionicons name="paw-outline" size={22} color={C.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.guideTitle}>{t('help.firstGuideTitle')}</Text>
            <Text style={s.guideSub}>{t('help.firstGuideSub')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={C.subtle} />
        </TouchableOpacity>

        {/* ── VEREIN (Anleitung für Vereine, auch ohne eigenen Verein) ── */}
        <TouchableOpacity
          testID="help-club-guide"
          style={s.guideCard}
          onPress={() => router.push('/club-guide' as never)}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={tg('cardTitle')}
          accessibilityHint={tg('helpSub')}
        >
          <View style={s.guideIcon}>
            <Ionicons name="business-outline" size={22} color={C.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.guideTitle}>{tg('cardTitle')}</Text>
            <Text style={s.guideSub}>{tg('helpSub')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={C.subtle} />
        </TouchableOpacity>

        {/* ── ANLEITUNG BETREUUNG (nach Rolle) ── */}
        <TouchableOpacity
          testID="help-care-guide"
          style={s.guideCard}
          onPress={() => router.push('/care-guide' as never)}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={tr('card_care_title')}
          accessibilityHint={tr('card_care_sub')}
        >
          <View style={s.guideIcon}>
            <Ionicons name="heart-outline" size={22} color={C.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.guideTitle}>{tr('card_care_title')}</Text>
            <Text style={s.guideSub}>{tr('card_care_sub')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={C.subtle} />
        </TouchableOpacity>

        {/* ── ANLEITUNG TRAINER (nach Rolle) ── */}
        <TouchableOpacity
          testID="help-trainer-guide"
          style={s.guideCard}
          onPress={() => router.push('/trainer-guide' as never)}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={tr('card_trainer_title')}
          accessibilityHint={tr('card_trainer_sub')}
        >
          <View style={s.guideIcon}>
            <Ionicons name="school-outline" size={22} color={C.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.guideTitle}>{tr('card_trainer_title')}</Text>
            <Text style={s.guideSub}>{tr('card_trainer_sub')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={C.subtle} />
        </TouchableOpacity>

        {/* ── Anleitungs-Karten in Vereinshub, Trainer Hub, Geteilte Hunde, Hundeprofil ein/aus (11.12.2026) ── */}
        <View style={s.guideCard} testID="help-guide-cards">
          <View style={{ flex: 1 }}>
            <Text style={s.guideTitle}>{tr('cards_toggle')}</Text>
            <Text style={s.guideSub}>{tr('cards_toggle_sub')}</Text>
          </View>
          <Switch
            testID="help-guide-cards-switch"
            accessibilityLabel={tr('cards_toggle')}
            value={guideCards.hidden.length === 0}
            disabled={!guideCards.hydrated}
            onValueChange={setAllGuideCardsVisible}
            trackColor={{ false: C.trackCardAlt, true: C.trackPrimary }}
            thumbColor="#fff"
          />
        </View>

        {/* ── KATEGORIEN ── */}
        {helpCategoryOrder(lifestyle).map((cat) => {
          const topics = topicsByCategory(cat);
          if (topics.length === 0) return null;
          return (
            <View key={cat}>
              <Text style={s.abschnitt}>{t(HELP_CATEGORY_LABEL_KEY[cat]).toUpperCase()}</Text>
              <View style={s.karte}>
                {topics.map((tp, i) => (
                  <TouchableOpacity
                    key={tp.id}
                    style={[s.zeile, i < topics.length - 1 && s.trenner]}
                    onPress={() => setTopic(tp)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={t(HELP_TOPIC_TITLE_KEY[tp.id])}
                  >
                    <Text style={s.zeileLabel}>{t(HELP_TOPIC_TITLE_KEY[tp.id])}</Text>
                    <Ionicons name="chevron-forward" size={16} color={C.subtle} />
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          );
        })}

        {/* ── HÄUFIGE FRAGEN (bestehende FAQ) ── */}
        <Text style={s.abschnitt}>{t('help.moreSection')}</Text>
        <View style={s.karte}>
          <TouchableOpacity
            style={s.zeile}
            onPress={() => router.push('/help')}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('help.faq')}
          >
            <Text style={s.zeileLabel}>{t('help.faqSupport')}</Text>
            <Ionicons name="chevron-forward" size={16} color={C.subtle} />
          </TouchableOpacity>
        </View>

        {/* ── RESET ── */}
        <TouchableOpacity
          style={s.resetBtn}
          onPress={onReset}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={t('help.resetAll')}
        >
          <Ionicons name="refresh-outline" size={18} color={C.accent} />
          <Text style={s.resetText}>{t('help.resetAll')}</Text>
        </TouchableOpacity>

        <View style={{ height: 60 }} />
      </ScrollView>

      <HelpSheet visible={topic != null} topic={topic} onClose={() => setTopic(null)} showDetails />
      <GuidedTour visible={tourOpen} onClose={() => setTourOpen(false)} steps={guidedTourKeys(lifestyle)} />
      <GuidedTour visible={firstTrackOpen} onClose={() => setFirstTrackOpen(false)} steps={FIRST_TRACK_GUIDE_ALL} />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  header: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16, gap: 12,
  },
  backBtn: {
    width: 38, height: 38, borderRadius: 12,
    backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border,
    alignItems: 'center', justifyContent: 'center',
  },
  headerSub: { fontSize: 9, color: C.muted, fontWeight: '700', letterSpacing: 2, marginBottom: 2 },
  headerTitle: { fontSize: 22, color: C.white, fontWeight: '900', letterSpacing: -0.4 },

  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 4 },

  tourCard: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    backgroundColor: C.accent, borderRadius: 18, padding: 16, marginBottom: 8,
  },
  tourIcon: {
    width: 42, height: 42, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.15)',
    alignItems: 'center', justifyContent: 'center',
  },
  tourTitle: { fontSize: 16, color: C.accentText, fontWeight: '900', letterSpacing: -0.2 },
  tourSub: { fontSize: 13, color: `${C.accentText}b0`, fontWeight: '600', marginTop: 2 },
  guideCard: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 16, marginTop: 4, marginBottom: 8,
  },
  guideIcon: {
    width: 42, height: 42, borderRadius: 12, backgroundColor: C.cardAlt,
    alignItems: 'center', justifyContent: 'center',
  },
  guideTitle: { fontSize: 16, color: C.white, fontWeight: '800', letterSpacing: -0.2 },
  guideSub: { fontSize: 13, color: C.muted, fontWeight: '600', marginTop: 2 },

  abschnitt: { fontSize: 10, color: C.muted, fontWeight: '700', letterSpacing: 1.5, marginTop: 24, marginBottom: 10 },
  karte: {
    backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.border, overflow: 'hidden',
  },
  zeile: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 18, paddingVertical: 16, minHeight: 56,
  },
  trenner: { borderBottomWidth: 1, borderBottomColor: C.border },
  zeileLabel: { flex: 1, fontSize: 15, color: C.white, fontWeight: '600' },

  resetBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    marginTop: 28, paddingVertical: 16, borderRadius: 14,
    borderWidth: 1, borderColor: C.border,
  },
  resetText: { fontSize: 15, color: C.accent, fontWeight: '700' },
});
