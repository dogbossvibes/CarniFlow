import { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useSession } from '@/hooks/useSession';
import { hideGuideCard, useGuideCardsHidden, type GuideCardId } from '@/stores/guideCardsHidden';
import { useRoleGuideT } from '@/features/help/roleGuide/roleGuideI18n';
import { shareGuide, type GuideShareId } from './guideShare';

// Einstieg zu einer Anleitung (Mockup kunden-anleitungen/mockup/anleitung-karten-ausblendbar.png):
// Antippen öffnet die Anleitung, Teilen schickt den Link weiter, «×» blendet die Karte aus.
// Zurückholen: Hilfe-Center › «Anleitungs-Karten zeigen». Liest und schreibt keine Kundendaten.
export function GuideEntryCard({ id, title, sub, route, shareTitle, shareId, variant = 'card' }: {
  id: GuideCardId;
  title: string;
  sub?: string;
  route: string;
  shareTitle: string;
  shareId: GuideShareId;
  /** card = grosse Karte; row = schmale Zeile in einer bestehenden Karte. */
  variant?: 'card' | 'row';
}) {
  const router = useRouter();
  const t = useRoleGuideT();
  const { session } = useSession();
  const { hidden, hydrated } = useGuideCardsHidden(session?.user.id);
  // Gerade eben ausgeblendet: statt der Karte kurz sagen, wo die Anleitung weiterhin ist.
  const [justHidden, setJustHidden] = useState(false);

  if (justHidden) {
    return <Text style={[s.note, variant === 'row' && s.noteRow]} accessibilityLiveRegion="polite" testID={`guide-entry-${id}-hidden`}>{t('entry_hidden')}</Text>;
  }
  if (!hydrated || hidden.includes(id)) return null;

  const share = (
    <TouchableOpacity style={s.icon} onPress={() => { void shareGuide(shareTitle, shareId); }}
      accessibilityRole="button" accessibilityLabel={t('share_btn')} testID={`guide-entry-${id}-share`}>
      <Ionicons name="share-outline" size={19} color={C.trackPrimary} accessible={false} />
    </TouchableOpacity>
  );
  const close = (
    <TouchableOpacity style={s.icon} onPress={() => { hideGuideCard(id); setJustHidden(true); }}
      accessibilityRole="button" accessibilityLabel={t('entry_hide')} testID={`guide-entry-${id}-hide`}>
      <Ionicons name="close" size={19} color={C.trackTextMut} accessible={false} />
    </TouchableOpacity>
  );

  if (variant === 'row') {
    return (
      <View style={s.row} testID={`guide-entry-${id}`}>
        <TouchableOpacity style={s.rowMain} onPress={() => router.push(route as never)} accessibilityRole="button"
          accessibilityLabel={title} testID={`guide-entry-${id}-open`}>
          <Ionicons name="help-circle-outline" size={18} color={C.trackPrimary} accessible={false} />
          <Text style={s.rowText}>{title} ›</Text>
        </TouchableOpacity>
        {share}
        {close}
      </View>
    );
  }
  return (
    <View style={s.card} testID={`guide-entry-${id}`}>
      <TouchableOpacity style={s.main} activeOpacity={0.85} onPress={() => router.push(route as never)}
        accessibilityRole="button" accessibilityLabel={sub ? `${title}. ${sub}` : title} testID={`guide-entry-${id}-open`}>
        <View style={s.badge}><Ionicons name="help" size={20} color="#04110F" accessible={false} /></View>
        <View style={s.flex}>
          <Text style={s.title}>{title}</Text>
          {sub ? <Text style={s.sub}>{sub}</Text> : null}
        </View>
      </TouchableOpacity>
      {share}
      {close}
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 2, borderRadius: 16, borderWidth: 1, borderColor: C.trackPrimary,
    backgroundColor: C.accentDim, paddingLeft: 12, paddingRight: 4, marginBottom: 14 },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 10 },
  badge: { width: 36, height: 36, borderRadius: 10, backgroundColor: C.trackPrimary, alignItems: 'center', justifyContent: 'center' },
  title: { color: C.trackText, fontSize: 15, fontWeight: '800' },
  sub: { color: C.trackTextSec, fontSize: 12, marginTop: 2, lineHeight: 17 },
  icon: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.trackBorder, marginTop: 4 },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  rowText: { color: C.trackPrimary, fontSize: 14, fontWeight: '700' },
  note: { color: C.trackTextSec, fontSize: 13, lineHeight: 19, marginBottom: 14 },
  noteRow: { marginTop: 8, marginBottom: 0 },
});
