import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { useTrainerStartT } from './i18nStart';

// Trainer-Hub ohne Kund:innen (Mockup trainer.png A, 11.12.2026): drei klare Schritte
// statt leerer Zahlen. Verschwindet, sobald die erste Kundin verbunden ist.
// Nur Anzeige; alle Ziele sind bestehende Bildschirme.
export function TrainerStartCard({ code, onProfile, onShare, onDates }: {
  /** null = noch kein Trainer-Profil (dann gibt es auch keinen Code). */
  code: string | null;
  onProfile: () => void;
  onShare: () => void;
  onDates: () => void;
}) {
  const t = useTrainerStartT();
  const hasProfile = !!code;
  const steps = [
    { key: 'profile', done: hasProfile, title: hasProfile ? t('startProfileDone') : t('startProfileTodo'),
      sub: hasProfile ? t('startProfileCode', { code }) : t('startProfileTodoSub'), onPress: onProfile },
    { key: 'invite', done: false, title: t('startInvite'), sub: t('startInviteSub'), onPress: hasProfile ? onShare : onProfile },
    { key: 'dates', done: false, title: t('startDates'), sub: t('startDatesSub'), onPress: onDates },
  ];
  return (
    <View style={s.card} testID="trainer-start">
      <Text style={s.title} accessibilityRole="header">{t('startTitle')}</Text>
      {steps.map((step, i) => (
        <TouchableOpacity key={step.key} style={s.row} onPress={step.onPress} activeOpacity={0.85} accessibilityRole="button"
          accessibilityLabel={`${step.title}. ${step.sub}`} accessibilityState={{ checked: step.done }}>
          <View style={[s.num, step.done && s.numDone]}>
            {step.done ? <Ionicons name="checkmark" size={14} color={C.accentText} /> : <Text style={s.numText}>{i + 1}</Text>}
          </View>
          <View style={s.flex}>
            <Text style={s.rowTitle}>{step.title}</Text>
            <Text style={s.rowSub} numberOfLines={2}>{step.sub}</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={C.subtle} />
        </TouchableOpacity>
      ))}
      {hasProfile ? <AnyvoButton label={t('startShare')} icon="share-outline" onPress={onShare} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  card:     { borderRadius: 18, borderWidth: 1.5, borderColor: C.accentMid, backgroundColor: C.trackCard, padding: 15, gap: 4, marginBottom: 16 },
  title:    { fontSize: 19, color: C.white, fontWeight: '900', marginBottom: 4 },
  row:      { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 },
  num:      { width: 26, height: 26, borderRadius: 13, backgroundColor: C.accentDim, alignItems: 'center', justifyContent: 'center' },
  numDone:  { backgroundColor: C.accent },
  numText:  { color: C.accent, fontWeight: '900', fontSize: 13 },
  flex:     { flex: 1 },
  rowTitle: { fontSize: 14.5, color: C.white, fontWeight: '800' },
  rowSub:   { fontSize: 12.5, color: C.muted, marginTop: 2 },
});
