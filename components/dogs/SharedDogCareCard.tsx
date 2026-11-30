import { Text, View } from 'react-native';
import { useT, type TranslationKey } from '@/i18n';
import { formatDate } from '@/i18n/format';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import type { SharedDogCare, SharedCareMedication } from '@/services/dogCareService';
import { styles } from './SharedDogsInbox';

function medicationLine(med: SharedCareMedication): string {
  const dose = med.dose_amount != null ? `${med.dose_amount} ${med.dose_unit ?? ''}`.trim() : med.dosage;
  return [dose, med.frequency].filter(Boolean).join(' · ');
}

function Field({ label, value }: { label: TranslationKey; value: string | null }) {
  const { t } = useT();
  if (!value) return null;
  return <View style={styles.copy}><Text style={styles.muted}>{t(label)}</Text><Text style={styles.text}>{value}</Text></View>;
}

/** Betreuungsansicht für Empfänger: nur lesen, nur was die aktive Freigabe erlaubt. */
export function SharedDogCareCard({ care }: { care: SharedDogCare }) {
  const { t } = useT();
  const allergies = care.allergies ?? [];
  const medications = care.medications ?? [];
  const careFields = care.care ? [care.care.feeding, care.care.daily_routine, care.care.good_to_know] : [];
  const emergencyFields = care.emergency ? [care.emergency.contact, care.emergency.vet, care.emergency.microchip] : [];
  return <>
    {care.accessUntil ? <Text style={styles.accent}>{t('care.accessUntil', { date: formatDate(new Date(care.accessUntil)) })}</Text> : null}
    {allergies.length ? <View style={[styles.card, { borderColor: 'rgba(255,107,107,0.45)', backgroundColor: 'rgba(255,107,107,0.08)' }]} accessibilityRole="summary">
      <Text style={[styles.accent, { color: '#ff8a8a' }]}>{t('care.allergies')}</Text>
      {allergies.map((a, i) => <Text key={`${a.name}:${i}`} style={styles.text}>{a.name}{a.note ? ` · ${a.note}` : ''}</Text>)}
    </View> : null}
    {care.medications !== null ? <AnyvoCard><Text style={styles.accent}>{t('care.medications')}</Text>
      {medications.length ? medications.map((m, i) => <View key={`${m.name}:${i}`} style={styles.copy}><Text style={styles.text}>{m.name}</Text>{medicationLine(m) ? <Text style={styles.muted}>{medicationLine(m)}</Text> : null}{m.note ? <Text style={styles.muted}>{m.note}</Text> : null}</View>) : <Text style={styles.muted}>{t('care.empty')}</Text>}
    </AnyvoCard> : null}
    {care.emergency ? <AnyvoCard><Text style={styles.accent}>{t('care.emergency')}</Text>
      <Field label="care.emergencyContact" value={care.emergency.contact} />
      <Field label="care.emergencyVet" value={care.emergency.vet} />
      <Field label="care.microchip" value={care.emergency.microchip} />
      {!emergencyFields.some(Boolean) ? <Text style={styles.muted}>{t('care.empty')}</Text> : null}
    </AnyvoCard> : null}
    {care.care ? <AnyvoCard><Text style={styles.accent}>{t('care.profileTitle')}</Text>
      <Field label="care.feeding" value={care.care.feeding} />
      <Field label="care.routine" value={care.care.daily_routine} />
      <Field label="care.goodToKnow" value={care.care.good_to_know} />
      {!careFields.some(Boolean) ? <Text style={styles.muted}>{t('care.empty')}</Text> : null}
    </AnyvoCard> : null}
    {care.care && care.commands.length ? <AnyvoCard><Text style={styles.accent}>{t('care.commands')}</Text>
      {care.commands.map((c, i) => <View key={`${c.name}:${i}`} style={styles.copy}><Text style={styles.text}>{c.verbal_cue ? `«${c.verbal_cue}»` : c.name}</Text>{[c.verbal_cue ? c.name : null, c.hand_signal].filter(Boolean).length ? <Text style={styles.muted}>{[c.verbal_cue ? c.name : null, c.hand_signal].filter(Boolean).join(' · ')}</Text> : null}</View>)}
    </AnyvoCard> : null}
  </>;
}
