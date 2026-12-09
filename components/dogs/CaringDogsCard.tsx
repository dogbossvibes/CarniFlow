import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { formatDate } from '@/i18n/format';
import { useSharedHealthDogs } from '@/hooks/useSharedHealthDogs';
import { caringDogs } from '@/features/dogs/sharing/model';

// Betreuung schneller finden (09.12.2026): Wer gerade einen fremden Hund betreut,
// sieht ihn oben in «Meine Hunde». Verschwindet von selbst, wenn die Freigabe endet.
// Nur Anzeige; Daten und Rechte kommen unverändert aus der Empfänger-Abfrage.
export function CaringDogsCard() {
  const { t } = useT();
  const router = useRouter();
  const { dogs } = useSharedHealthDogs();
  const caring = caringDogs(dogs);
  if (!caring.length) return null;
  return (
    <View style={s.wrap}>
      {caring.map(({ dog, until }) => {
        const owner = dog.ownerName;
        const sub = until
          ? (owner ? t('careHub.fromUntil', { owner, date: formatDate(new Date(until)) }) : t('careHub.untilOnly', { date: formatDate(new Date(until)) }))
          : (owner ? t('careHub.from', { owner }) : t('sharing.unlimited'));
        const title = t('careHub.youCare', { name: dog.name });
        return (
          <TouchableOpacity key={dog.id} style={s.card} activeOpacity={0.86} accessibilityRole="button"
            accessibilityLabel={`${title}, ${sub}`} onPress={() => router.push(`/shared-dog/${dog.id}` as never)}>
            <View style={s.row}>
              <View style={s.icon}><Ionicons name="hand-left-outline" size={18} color={C.trackPrimary} /></View>
              <View style={{ flex: 1 }}>
                <Text style={s.title} numberOfLines={1}>{title}</Text>
                <Text style={s.sub} numberOfLines={1}>{sub}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={C.trackTextMut} />
            </View>
            <Text style={s.hint}>{t('careHub.receivedHint')}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  wrap:  { gap: 10, marginBottom: 10 },
  card:  { borderRadius: 20, borderWidth: 1.5, borderColor: C.accentMid, backgroundColor: C.trackCard, padding: 14, gap: 8 },
  row:   { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon:  { width: 38, height: 38, borderRadius: 12, backgroundColor: C.accentDim, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16, color: C.trackText, fontWeight: '800' },
  sub:   { fontSize: 12.5, color: C.trackTextSec, fontWeight: '600', marginTop: 2 },
  hint:  { fontSize: 12.5, color: C.trackPrimary, fontWeight: '700' },
});
