import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useWebT } from '@/features/web/webI18n';

/** Browser-Ansicht: Hinweis für Bereiche, die es nur in der App gibt. */
export default function WebOnlyScreen() {
  const t = useWebT();
  const router = useRouter();
  return (
    <View style={s.wrap}>
      <View style={s.card}>
        <Text accessibilityRole="header" style={s.title}>{t('onlyAppTitle')}</Text>
        <Text style={s.body}>{t('onlyAppBody')}</Text>
        <Pressable accessibilityRole="button" style={s.button} onPress={() => router.replace('/groups')}>
          <Text style={s.buttonText}>{t('toGroups')}</Text>
        </Pressable>
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 440, backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.border, padding: 24, gap: 12 },
  title: { fontSize: 20, color: C.white, fontWeight: '800' },
  body: { fontSize: 15, color: C.muted, lineHeight: 22 },
  button: { minHeight: 48, backgroundColor: C.accent, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  buttonText: { fontSize: 15, color: C.accentText, fontWeight: '800' },
});
