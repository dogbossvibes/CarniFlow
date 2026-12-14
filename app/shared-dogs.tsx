import { Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { SharedDogsInbox, styles } from '@/components/dogs/SharedDogsInbox';
import { GuideEntryCard } from '@/features/help/guideShare/GuideEntryCard';
import { useRoleGuideT } from '@/features/help/roleGuide/roleGuideI18n';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

// Direkter Einstieg «Geteilte Hunde» (z. B. aus Anyvis), gleicher Inhalt wie
// der Bereich «Geteilt» im Hunde-Tab.
export default function SharedDogsRoute() {
  const router = useRouter();
  const { t } = useT();
  const tr = useRoleGuideT();
  return <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={STACK_SCREEN_EDGES}>
    <View style={[styles.row, { paddingHorizontal: 12 }]}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('common.back')} onPress={() => router.back()} style={{ padding: 12 }}><Ionicons name="chevron-back" size={24} color={C.white} /></TouchableOpacity>
      <Text style={[styles.title, styles.flex]} accessibilityRole="header">{t('sharing.sharedDogsTitle')}</Text>
    </View>
    {/* Anleitung Betreuung (11.12.2026), ausblendbar. */}
    <View style={{ paddingHorizontal: 16, paddingTop: 4 }}>
      <GuideEntryCard id="care-shared" title={tr('entry_care_title')} sub={tr('entry_care_sub')} route="/care-guide"
        shareTitle={tr('msg_care_a')} shareId="betreuung-abgeben" />
    </View>
    <SharedDogsInbox />
  </SafeAreaView>;
}
