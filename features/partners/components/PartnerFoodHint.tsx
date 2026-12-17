import { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { usePartnerT } from '../i18n';
import { primaryOffer } from '../offers';
import { AdLabel } from './PartnerOfferCard';

// Kleine Zeile unter dem Feld «Futter» bzw. «Fütterung» (Mockup pokusa/mockup-bereiche.png, Bild 2).
// Nur auf eigenen Bearbeiten-Seiten einsetzen, nie für Betreuungspersonen oder in der Gesundheitsakte.
export function PartnerFoodHint() {
  const pt = usePartnerT();
  const router = useRouter();
  const offer = useMemo(() => primaryOffer(), []);
  if (!offer) return null;
  const label = pt('foodHint', { name: offer.shortName, percent: offer.percent, code: offer.code });
  return (
    <TouchableOpacity style={s.row} activeOpacity={0.7} onPress={() => router.push('/partner-vorteile' as never)}
      accessibilityRole="link" accessibilityLabel={`${pt('adLabel')}. ${label}`}>
      <AdLabel />
      <Text style={s.txt} numberOfLines={2}>{label}</Text>
      <Ionicons name="chevron-forward" size={15} color={C.accent} />
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, paddingVertical: 4 },
  txt: { flex: 1, color: C.textMuted, fontSize: 12.5 },
});

