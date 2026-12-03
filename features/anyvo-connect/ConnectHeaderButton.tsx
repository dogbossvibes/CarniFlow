import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { useCommunityT } from '@/features/community/i18n';
import { badgeText } from './connectModel';

// Startbildschirm oben rechts: öffnet ANYVO Connect, Zahl = Ungelesenes + Anfragen.
export function ConnectHeaderButton({ count }: { count: number }) {
  const router = useRouter();
  const t = useCommunityT();
  const b = badgeText(count);
  return (
    <TouchableOpacity style={[s.btn, b ? s.btnOn : null]} onPress={() => router.push('/anyvo-connect' as never)}
      hitSlop={8} accessibilityRole="button" testID="home-connect-button"
      accessibilityLabel={b ? t('cxOpenUnread', { count }) : t('cxOpen')}>
      <Ionicons name="chatbubbles-outline" size={20} color={b ? C.trackPrimary : C.white} accessible={false} />
      {b ? <View style={s.dot}><Text style={s.dotTxt}>{b}</Text></View> : null}
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  btn: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#13131E', borderWidth: 1, borderColor: '#1C1C2C', alignItems: 'center', justifyContent: 'center' },
  btnOn: { borderColor: C.trackPrimary },
  dot: { position: 'absolute', top: -6, right: -7, minWidth: 21, height: 21, borderRadius: 11, paddingHorizontal: 5, backgroundColor: C.trackPrimary, borderWidth: 2, borderColor: '#09090F', alignItems: 'center', justifyContent: 'center' },
  dotTxt: { color: '#04110F', fontSize: 11, fontWeight: '900' },
});
