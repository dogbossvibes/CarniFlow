import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { haptic } from '@/lib/haptics';
import { useT } from '@/i18n';
import { useSession } from '@/hooks/useSession';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { DOG_LIFESTYLES, LIFESTYLE_LABEL, setDogLifestyle, useDogLifestyle, type DogLifestyle } from '@/stores/dogLifestyle';
import { setHomeScreenConfig, useHomeScreenConfig } from '@/stores/homeScreenConfig';
import { applyLifestyleToHomeConfig } from '@/features/home/lifestyleHome';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

// «Wie lebst du mit deinem Hund?» im Profil (12.12.2026). Die Wahl ist lokal
// und ändert nur, was die Startseite zusätzlich zeigt («Als Nächstes» bei
// Alltag/Beides). Die Startseiten-Widgets werden NUR auf Knopfdruck angepasst
// (ausblenden, nie löschen), damit niemandem still etwas verschwindet.
export default function LifestyleScreen() {
  const router = useRouter();
  const { t } = useT();
  const { user } = useSession();
  const uid = user?.id ?? null;
  const { lifestyle } = useDogLifestyle(uid);
  const homeConfig = useHomeScreenConfig(uid);
  const [applied, setApplied] = useState(false);

  const choose = (value: DogLifestyle) => {
    if (!uid) return;
    haptic.selection();
    setApplied(false);
    setDogLifestyle(uid, value);
  };

  const applyHome = () => {
    haptic.success();
    setHomeScreenConfig(applyLifestyleToHomeConfig(homeConfig, lifestyle));
    setApplied(true);
  };

  return (
    <SafeAreaView style={s.safe} edges={STACK_SCREEN_EDGES}>
      <View style={s.header}>
        <TouchableOpacity style={s.backBtn} onPress={() => router.back()} activeOpacity={0.7}
          accessibilityRole="button" accessibilityLabel={t('common.back')}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.headerSub}>ANYVO</Text>
          <Text style={s.headerTitle} accessibilityRole="header">{t('lifestyle.settingTitle')}</Text>
        </View>
      </View>

      <ScrollView style={s.scroll} contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        <Text style={s.intro}>{t('lifestyle.hint')}</Text>

        <View style={s.karte}>
          {DOG_LIFESTYLES.map((value, i) => {
            const active = value === lifestyle;
            return (
              <TouchableOpacity
                key={value}
                style={[s.zeile, i < DOG_LIFESTYLES.length - 1 && s.zeileTrenner]}
                onPress={() => choose(value)}
                activeOpacity={0.7}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                accessibilityLabel={t(LIFESTYLE_LABEL[value].title)}
                accessibilityHint={t(LIFESTYLE_LABEL[value].sub)}
              >
                <View style={{ flex: 1 }}>
                  <Text style={s.zeileLabel}>{t(LIFESTYLE_LABEL[value].title)}</Text>
                  <Text style={s.zeileSub}>{t(LIFESTYLE_LABEL[value].sub)}</Text>
                </View>
                {active
                  ? <Ionicons name="checkmark-circle" size={22} color={C.accent} />
                  : <View style={s.radio} />}
              </TouchableOpacity>
            );
          })}
        </View>

        {(lifestyle === 'alltag' || lifestyle === 'beides') && (
          <View style={s.apply}>
            <AnyvoButton label={t('lifestyle.applyHome')} onPress={applyHome} variant="secondary" disabled={applied} />
            <Text style={s.note} accessibilityLiveRegion="polite">{applied ? t('lifestyle.applyHomeDone') : t(lifestyle === 'beides' ? 'lifestyle.applyHomeHintBoth' : 'lifestyle.applyHomeHint')}</Text>
          </View>
        )}

        <View style={{ height: 60 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe:   { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16, gap: 12 },
  backBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  headerSub:   { fontSize: 11, color: C.textMuted, fontWeight: '700', letterSpacing: 2, marginBottom: 2 },
  headerTitle: { fontSize: 22, color: C.white, fontWeight: '900', letterSpacing: -0.4 },

  scroll:  { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 4 },
  intro:   { fontSize: 15, color: C.textMuted, lineHeight: 22, marginBottom: 24 },

  karte:   { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, overflow: 'hidden' },
  zeile:   { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 16, minHeight: 64 },
  zeileTrenner: { borderBottomWidth: 1, borderBottomColor: C.border },
  zeileLabel:   { fontSize: 16, color: C.white, fontWeight: '600', marginBottom: 2 },
  zeileSub:     { fontSize: 13, color: C.textMuted },
  radio:   { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: C.borderLight },

  apply:   { marginTop: 20, gap: 10 },
  note:    { fontSize: 13, color: C.textMuted, lineHeight: 19, paddingHorizontal: 4 },
});
