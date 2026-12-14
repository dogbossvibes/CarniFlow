import { C } from '@/constants/colors';
import { SUPPORT_EMAIL } from '@/constants/support';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import {
  Alert,
  LayoutAnimation,
  Linking,
  Platform,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  TouchableOpacity,
  UIManager,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useT } from '@/i18n';
import { openLink } from '@/lib/openLink';
import { HARNESS_TYPES } from '@/features/zughund/HarnessInfo';
import { useZughundT } from '@/features/zughund/i18n';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';


// Alte Architektur braucht ein Opt-in für LayoutAnimation auf Android.
if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

export default function HelpScreen() {
  const router = useRouter();
  const { t } = useT();
  const zt = useZughundT();
  // ?open=pullHeat (Wetter-Karte, Zughund-Teil): diese Frage gleich aufgeklappt zeigen.
  const { open } = useLocalSearchParams<{ open?: string }>();
  // Geschirr-Erklärung: dieselben Texte wie im ⓘ-Blatt beim Lauf-Start.
  const harnessAnswer = [
    zt('harnessFaqIntro'),
    ...HARNESS_TYPES.map(h => `${zt(h.title)}${h.example ? ` (${zt(h.example)})` : ''}: ${zt(h.body)}`),
  ].join('\n\n');
  const faqs = [
    { frage: t('help.faqDogQuestion'), antwort: t('help.faqDogAnswer') },
    { frage: t('help.faqTrainingQuestion'), antwort: t('help.faqTrainingAnswer') },
    { frage: zt('harnessFaqQ'), antwort: harnessAnswer },
    { frage: zt('heatFaqQ'), antwort: zt('heatFaqA'), id: 'pullHeat' },
    { frage: t('help.faqRatingQuestion'), antwort: t('help.faqRatingAnswer') },
    { frage: t('help.faqTrainerQuestion'), antwort: t('help.faqTrainerAnswer') },
    { frage: t('help.faqNotificationsQuestion'), antwort: t('help.faqNotificationsAnswer') },
    { frage: t('help.faqActiveQuestion'), antwort: t('help.faqActiveAnswer') },
    { frage: t('help.faqDataQuestion'), antwort: t('help.faqDataAnswer') },
    { frage: t('help.faqDeleteQuestion'), antwort: t('help.faqDeleteAnswer') },
  ];
  const [offen, setOffen] = useState<number | null>(() => {
    const i = faqs.findIndex(f => 'id' in f && f.id === open);
    return i >= 0 ? i : null;
  });

  // Über ?open geöffnete Frage einmal ins Bild holen (sie kann unter dem sichtbaren Bereich liegen).
  const scrollRef = useRef<ScrollViewInstance>(null);
  const [initialOpen] = useState(offen);
  const wrapY = useRef<number | null>(null);
  const itemY = useRef<number | null>(null);
  const scrolled = useRef(false);
  const scrollToInitial = () => {
    if (scrolled.current || initialOpen == null || wrapY.current == null || itemY.current == null) return;
    scrolled.current = true;
    scrollRef.current?.scrollTo({ y: Math.max(0, wrapY.current + itemY.current - 12), animated: false });
  };

  const toggle = (i: number) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOffen(prev => (prev === i ? null : i));
  };

  const handleKontakt = async () => {
    const url = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('ANYVO Support')}`;
    const ok = await Linking.canOpenURL(url);
    if (ok) {
      void openLink(url);
    } else {
      Alert.alert(t('help.contact'), t('help.mailFallback', { email: SUPPORT_EMAIL }));
    }
  };

  return (
    <SafeAreaView style={s.safe} edges={STACK_SCREEN_EDGES}>
      <View style={s.header}>
        <TouchableOpacity style={s.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.headerSub}>{t('profile.secSupport')}</Text>
          <Text style={s.headerTitle}>{t('help.faqSupport')}</Text>
        </View>
      </View>

      <ScrollView
        ref={scrollRef}
        style={s.scroll}
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
      >
        <Text style={s.intro}>
          {t('help.intro')}
        </Text>

        <Text style={s.abschnitt}>{t('help.faqUpper')}</Text>
        <View style={s.faqWrap} onLayout={e => { wrapY.current = e.nativeEvent.layout.y; scrollToInitial(); }}>
          {faqs.map((f, i) => {
            const aktiv = offen === i;
            return (
              <View key={f.frage} style={[s.faqItem, i < faqs.length - 1 && s.faqTrenner]}
                onLayout={i === initialOpen ? e => { itemY.current = e.nativeEvent.layout.y; scrollToInitial(); } : undefined}>
                <TouchableOpacity
                  style={s.faqKopf}
                  onPress={() => toggle(i)}
                  activeOpacity={0.7}
                >
                  <Text style={s.faqFrage}>{f.frage}</Text>
                  <Ionicons
                    name={aktiv ? 'chevron-up' : 'chevron-down'}
                    size={16}
                    color={aktiv ? C.accent : C.subtle}
                  />
                </TouchableOpacity>
                {aktiv && <Text style={s.faqAntwort}>{f.antwort}</Text>}
              </View>
            );
          })}
        </View>

        <Text style={s.abschnitt}>{t('help.moreQuestionsUpper')}</Text>
        <TouchableOpacity style={s.kontaktKarte} onPress={handleKontakt} activeOpacity={0.8}>
          <View style={s.kontaktIcon}>
            <Ionicons name="mail-outline" size={20} color={C.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.kontaktTitel}>{t('help.contactSupport')}</Text>
            <Text style={s.kontaktSub}>{SUPPORT_EMAIL}</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={C.subtle} />
        </TouchableOpacity>

        <View style={{ height: 60 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe:   { flex: 1, backgroundColor: C.bg },
  header: {
    flexDirection:     'row',
    alignItems:        'center',
    paddingHorizontal: 20,
    paddingTop:        12,
    paddingBottom:     16,
    gap:               12,
  },
  backBtn: {
    width: 38, height: 38, borderRadius: 12,
    backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border,
    alignItems: 'center', justifyContent: 'center',
  },
  headerSub:   { fontSize: 9, color: C.muted, fontWeight: '700', letterSpacing: 2, marginBottom: 2 },
  headerTitle: { fontSize: 22, color: C.white, fontWeight: '900', letterSpacing: -0.4 },

  scroll:  { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 4 },

  intro: { fontSize: 14, color: C.muted, lineHeight: 22, marginBottom: 28 },

  abschnitt: {
    fontSize:      10,
    color:         C.muted,
    fontWeight:    '700',
    letterSpacing: 1.5,
    marginBottom:  10,
  },

  faqWrap: {
    backgroundColor: C.card,
    borderRadius:    16,
    borderWidth:     1,
    borderColor:     C.border,
    overflow:        'hidden',
    marginBottom:    28,
  },
  faqItem:    { paddingHorizontal: 18 },
  faqTrenner: { borderBottomWidth: 1, borderBottomColor: C.border },
  faqKopf: {
    flexDirection:  'row',
    alignItems:     'center',
    gap:            12,
    paddingVertical: 16,
  },
  faqFrage:   { flex: 1, fontSize: 14, color: C.white, fontWeight: '600', lineHeight: 20 },
  faqAntwort: {
    fontSize:   13,
    color:      'rgba(255,255,255,0.6)',
    lineHeight: 21,
    paddingBottom: 16,
    paddingRight:  4,
  },

  kontaktKarte: {
    flexDirection:   'row',
    alignItems:      'center',
    gap:             14,
    backgroundColor: C.card,
    borderRadius:    16,
    borderWidth:     1,
    borderColor:     C.border,
    padding:         16,
  },
  kontaktIcon: {
    width: 42, height: 42, borderRadius: 12,
    backgroundColor: C.accentDim,
    alignItems: 'center', justifyContent: 'center',
  },
  kontaktTitel: { fontSize: 15, color: C.white, fontWeight: '700', marginBottom: 2 },
  kontaktSub:   { fontSize: 13, color: C.muted },
});
