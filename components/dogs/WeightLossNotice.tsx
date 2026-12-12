import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { formatDate, formatNumber } from '@/i18n/format';
import { fromISODate } from '@/features/dogs/dateInput';
import type { strongWeightLoss } from '@/features/dogs/weightJournal';

type Loss = NonNullable<ReturnType<typeof strongWeightLoss>>;

/**
 * Ruhiger Hinweis bei deutlicher Abnahme (mehr als 10 % in 3 Monaten), 12.12.2026.
 * Keine Mitteilung, keine Diagnose. «Abnehmen ist geplant» blendet ihn auf diesem Gerät aus.
 */
export function WeightLossNotice({ loss, dogName, isOwner, planned, onPlanned, onVet, compact = false }: {
  loss: Loss; dogName: string; isOwner: boolean; planned: boolean;
  onPlanned: (planned: boolean) => void; onVet: () => void; compact?: boolean;
}) {
  const { t, locale } = useT();
  const day = fromISODate(loss.from.entry_date);
  // Kurzform für die Übersicht, ausgeschrieben im Satz (sonst «15. Okt..» am Satzende).
  const since = day ? formatDate(day, { day: 'numeric', month: compact ? 'short' : 'long' }, locale) : loss.from.entry_date;
  const kg = formatNumber(loss.loss, { minimumFractionDigits: 1, maximumFractionDigits: 2 }, locale);
  const percent = formatNumber(loss.percent, { minimumFractionDigits: 1, maximumFractionDigits: 1 }, locale);

  if (planned) {
    if (compact) return null;
    return <View style={s.hiddenRow}>
      <Text style={s.hiddenText}>{t('weightJournal.lossHidden')}</Text>
      {isOwner ? <TouchableOpacity accessibilityRole="button" onPress={() => onPlanned(false)} style={s.link}><Text style={s.linkText}>{t('weightJournal.lossShowAgain')}</Text></TouchableOpacity> : null}
    </View>;
  }
  if (compact) return <Text style={s.short}>{t('weightJournal.lossShort', { percent: `−${percent}`, date: since })}</Text>;
  return <View style={s.box} accessibilityRole="alert">
    <Text style={s.title}>{t('weightJournal.lossTitle', { name: dogName })}</Text>
    <Text style={s.body}>{t('weightJournal.lossBody', { loss: `−${kg}`, percent: `−${percent}`, date: since })}</Text>
    {isOwner ? <View style={s.actions}>
      <TouchableOpacity accessibilityRole="button" onPress={() => onPlanned(true)} style={s.pill}><Text style={s.pillText}>{t('weightJournal.lossPlanned')}</Text></TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" onPress={onVet} style={s.pill}><Text style={s.pillText}>{t('weightJournal.lossVet')}</Text></TouchableOpacity>
    </View> : null}
  </View>;
}

const s = StyleSheet.create({
  box: { backgroundColor: 'rgba(255,181,71,0.10)', borderWidth: 1, borderColor: 'rgba(255,181,71,0.5)', borderRadius: 14, padding: 14, gap: 6 },
  title: { color: C.trackWarning, fontSize: 15, fontWeight: '700' },
  body: { color: C.trackText, fontSize: 14, lineHeight: 20 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  pill: { minHeight: 44, justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: C.borderLight, backgroundColor: C.trackCardAlt, paddingHorizontal: 14 },
  pillText: { color: C.trackText, fontSize: 14, fontWeight: '600' },
  short: { color: C.trackWarning, fontSize: 12.5, fontWeight: '700', marginTop: 4 },
  hiddenRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  hiddenText: { color: C.trackTextSec, fontSize: 13 },
  link: { minHeight: 44, justifyContent: 'center' },
  linkText: { color: C.trackPrimary, fontSize: 14 },
});
