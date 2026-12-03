import { Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { SharedDogsInbox, styles } from '@/components/dogs/SharedDogsInbox';

// Direkter Einstieg «Geteilte Hunde» (z. B. aus Anyvis), gleicher Inhalt wie
// der Bereich «Geteilt» im Hunde-Tab.
export default function SharedDogsRoute() {
  const router = useRouter();
  const { t } = useT();
  return <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top']}>
    <View style={[styles.row, { paddingHorizontal: 12 }]}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('common.back')} onPress={() => router.back()} style={{ padding: 12 }}><Ionicons name="chevron-back" size={24} color={C.white} /></TouchableOpacity>
      <Text style={[styles.title, styles.flex]} accessibilityRole="header">{t('sharing.sharedDogsTitle')}</Text>
    </View>
    <SharedDogsInbox />
  </SafeAreaView>;
}
