import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { styles } from '@/components/dogs/SharedDogsInbox';
import { MySharedSuccesses } from '@/features/community/MySharedSuccesses';
import { useShareT } from '@/features/community/shareI18n';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

// «Geteilte Erfolge» als eigene Seite (Geteilt aufräumen, Variante A, 12.12.2026):
// Liste mit «Nicht mehr teilen» und der Schalter «Pfoten-Mitteilung» stehen hier
// statt mitten im Bereich «Geteilt».
export default function SharedSuccessesRoute() {
  const router = useRouter();
  const { t } = useT();
  const shareT = useShareT();
  return <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={STACK_SCREEN_EDGES}>
    <View style={[styles.row, { paddingHorizontal: 12 }]}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('common.back')} onPress={() => router.back()} style={{ padding: 12 }}><Ionicons name="chevron-back" size={24} color={C.white} /></TouchableOpacity>
      <Text style={[styles.title, styles.flex]} accessibilityRole="header">{shareT('mySharesTitle')}</Text>
    </View>
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 60 }]}>
      <MySharedSuccesses hideTitle />
    </ScrollView>
  </SafeAreaView>;
}
