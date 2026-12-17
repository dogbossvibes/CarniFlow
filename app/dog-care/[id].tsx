import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { PartnerFoodHint } from '@/features/partners/components/PartnerFoodHint';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { AnyvoBottomSheet } from '@/components/ui/AnyvoBottomSheet';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import { Input } from '@/components/ui/Input';
import { KeyboardAwareScrollView } from '@/components/ui/KeyboardAwareScrollView';
import { useToast } from '@/components/ui/Toast';
import { useT, type TranslationKey } from '@/i18n';
import { useSession } from '@/lib/session-context';
import { getDogById } from '@/services/dogs';
import { getCommands } from '@/features/dogs/dogCommands';
import { formatCareChangedAt } from '@/features/dogs/careChangedAt';
import { CARE_FIELD_LIMITS, CARE_TEXT_FIELDS, EMPTY_CARE_INPUT, loadDogCareProfile, normalizeCareInput, saveDogCareProfileChecked, type CareProfileSnapshot, type CareTextField, type DogCareProfileInput } from '@/services/dogCareService';

const FIELDS: { key: CareTextField; label: TranslationKey; placeholder: TranslationKey }[] = [
  { key: 'feeding', label: 'care.feeding', placeholder: 'care.feedingPlaceholder' },
  { key: 'daily_routine', label: 'care.routine', placeholder: 'care.routinePlaceholder' },
  { key: 'good_to_know', label: 'care.goodToKnow', placeholder: 'care.goodToKnowPlaceholder' },
  { key: 'emergency_contact', label: 'care.emergencyContact', placeholder: 'care.emergencyContactPlaceholder' },
  { key: 'emergency_vet', label: 'care.emergencyVet', placeholder: 'care.emergencyVetPlaceholder' },
];
const EMPTY = (): Record<CareTextField, string> => Object.fromEntries(CARE_TEXT_FIELDS.map(field => [field, ''])) as Record<CareTextField, string>;
const LABEL = Object.fromEntries(FIELDS.map(field => [field.key, field.label])) as Record<CareTextField, TranslationKey>;
const asText = (input: DogCareProfileInput): Record<CareTextField, string> => Object.fromEntries(CARE_TEXT_FIELDS.map(field => [field, input[field] ?? ''])) as Record<CareTextField, string>;

interface CareConflict { current: CareProfileSnapshot; proposal: DogCareProfileInput; conflicts: CareTextField[]; choice: Record<string, 'mine' | 'theirs'> }

// Betreuungs-Steckbrief (30.11.2026). Speichern ist erst nach erfolgreichem
// Laden möglich, damit ein Ladefehler nie einen bestehenden Steckbrief leert.
export default function DogCareProfileRoute() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const dogId = typeof id === 'string' ? id : '';
  const { user } = useSession();
  const { t, locale } = useT();
  const { showToast, toast } = useToast();
  const [values, setValues] = useState<Record<CareTextField, string>>(EMPTY);
  const [dogName, setDogName] = useState('');
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'notOwner'>('loading');
  const [saving, setSaving] = useState(false);
  // Stand beim Öffnen (Version = updated_at): Grundlage für die Versionsprüfung beim Speichern.
  const [base, setBase] = useState<CareProfileSnapshot>({ values: EMPTY_CARE_INPUT(), version: null });
  const [conflict, setConflict] = useState<CareConflict | null>(null);
  const generation = useRef(0);

  const load = useCallback(async () => {
    if (!dogId || !user) return;
    const run = ++generation.current;
    try {
      const [dog, profile] = await Promise.all([getDogById(dogId), loadDogCareProfile(dogId)]);
      if (run !== generation.current) return;
      if (dog.error || !dog.data) throw new Error('load');
      setDogName(dog.data.name);
      if (dog.data.owner_id !== user.id) { setState('notOwner'); return; }
      if (profile.error) throw new Error('load');
      const next = EMPTY();
      for (const field of CARE_TEXT_FIELDS) next[field] = profile.data?.[field] ?? '';
      setValues(next);
      setBase({ values: profile.data ?? EMPTY_CARE_INPUT(), version: profile.version ?? null });
      setState('ready');
    } catch { if (run === generation.current) setState('error'); }
  }, [dogId, user]);

  // Nur laden, solange noch nichts geladen ist: ein erneuter Fokus überschreibt nie Eingaben.
  useFocusEffect(useCallback(() => { if (state === 'loading') void load(); }, [load, state]));
  useEffect(() => () => { generation.current += 1; }, []);

  const submit = async (input: DogCareProfileInput, against: CareProfileSnapshot) => {
    if (state !== 'ready' || saving) return;
    setSaving(true);
    // Kommandos nur lesen und als Kopie mitgeben; die lokale Liste bleibt unverändert.
    const commands = await getCommands(dogId).catch(() => undefined);
    const result = await saveDogCareProfileChecked(dogId, input, against, commands);
    setSaving(false);
    if (result.status === 'error') { showToast(t('care.saveFailed')); return; }
    if (result.status === 'conflict') {
      // Nichts überschrieben: die Person wählt pro Feld, die eigene Fassung ist vorausgewählt.
      setConflict({ ...result, choice: Object.fromEntries(result.conflicts.map(field => [field, 'mine'])) });
      return;
    }
    setConflict(null);
    setBase(result.snapshot);
    if (result.fromOtherDevice.length) {
      // Felder, die auf einem anderen Gerät geändert wurden, im Formular nachziehen.
      const saved = asText(result.snapshot.values);
      setValues(current => ({ ...current, ...Object.fromEntries(result.fromOtherDevice.map(field => [field, saved[field]])) }));
      const fields = result.fromOtherDevice.map(field => t(LABEL[field])).join(', ');
      const when = formatCareChangedAt(result.otherChangedAt, t, locale);
      showToast(when ? t('care.savedMergedAt', { when, fields }) : t('care.savedMerged', { fields }));
      return;
    }
    showToast(t('care.saved'));
  };
  const conflictBody = (current: CareConflict) => {
    const fields = current.conflicts.map(field => t(LABEL[field])).join(', ');
    const when = formatCareChangedAt(current.current.version, t, locale);
    return when ? t('care.conflictBodyAt', { fields, when }) : t('care.conflictBody', { fields });
  };
  const save = () => submit(normalizeCareInput(values), base);
  const resolveConflict = () => {
    if (!conflict) return;
    const resolved = { ...conflict.proposal };
    for (const field of conflict.conflicts) if (conflict.choice[field] === 'theirs') resolved[field] = conflict.current.values[field];
    setValues(asText(resolved));
    void submit(resolved, conflict.current);
  };

  return <View style={s.root}><SafeAreaView edges={['top', 'bottom']} style={s.flex}>
    <View style={s.header}>
      <TouchableOpacity style={s.iconButton} onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={t('common.back')}><Ionicons name="chevron-back" size={20} color={C.trackText} /></TouchableOpacity>
      <View style={s.headerText}><Text style={s.headerTitle}>{t('care.profileTitle')}</Text>{dogName ? <Text style={s.headerDog}>{dogName}</Text> : null}</View>
      <View style={s.headerSpacer} />
    </View>
    {state === 'loading' ? <View style={s.center}><ActivityIndicator size="large" color={C.trackPrimary} /></View>
      : state === 'error' ? <View style={s.center}><Text style={s.muted}>{t('care.loadFailed')}</Text><AnyvoButton label={t('health.uxRetry')} onPress={() => setState('loading')} /></View>
      : state === 'notOwner' ? <View style={s.center}><Text style={s.muted}>{t('health.shareOwnerOnly')}</Text></View>
      : <KeyboardAwareScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
        <AnyvoCard><Text style={s.muted}>{t('care.profileHint')}</Text></AnyvoCard>
        {FIELDS.map(field => <AnyvoCard key={field.key}>
          <Input label={t(field.label)} placeholder={t(field.placeholder)} value={values[field.key]} multiline maxLength={CARE_FIELD_LIMITS[field.key]}
            autoCapitalize="sentences" autoCorrect style={s.multiline} textAlignVertical="top"
            onChangeText={value => setValues(current => ({ ...current, [field.key]: value }))} />
          {/* Partnerangebot unter «Fütterung» (Pokusa, 17.12.2026): Seite ist nur für die Halter:in (notOwner). */}
          {field.key === 'feeding' ? <PartnerFoodHint /> : null}
        </AnyvoCard>)}
        <AnyvoButton label={t('care.save')} icon="checkmark" onPress={() => void save()} loading={saving} />
      </KeyboardAwareScrollView>}
  </SafeAreaView>
  <AnyvoBottomSheet visible={!!conflict} onClose={() => setConflict(null)} title={t('care.conflictTitle')}>
    {conflict ? <View style={s.sheet}>
      <Text style={s.muted}>{conflictBody(conflict)}</Text>
      {conflict.conflicts.map(field => <View key={field} style={s.conflictField}>
        <Text style={s.conflictLabel}>{t(LABEL[field])}</Text>
        {(['mine', 'theirs'] as const).map(option => {
          const selected = conflict.choice[field] === option;
          const value = option === 'mine' ? conflict.proposal[field] : conflict.current.values[field];
          return <TouchableOpacity key={option} style={[s.option, selected && s.optionActive]} onPress={() => setConflict(current => current ? { ...current, choice: { ...current.choice, [field]: option } } : current)}
            accessibilityRole="radio" accessibilityState={{ checked: selected }} accessibilityLabel={t(option === 'mine' ? 'care.conflictMine' : 'care.conflictTheirs')}>
            <Text style={[s.optionLabel, selected && s.optionLabelActive]}>{t(option === 'mine' ? 'care.conflictMine' : 'care.conflictTheirs')}</Text>
            <Text style={s.optionValue}>{value ?? t('care.empty')}</Text>
          </TouchableOpacity>;
        })}
      </View>)}
      <View style={s.sheetActions}>
        <AnyvoButton label={t('health.shareCancel')} variant="secondary" onPress={() => setConflict(null)} />
        <AnyvoButton label={t('care.save')} icon="checkmark" onPress={resolveConflict} loading={saving} />
      </View>
    </View> : null}
  </AnyvoBottomSheet>{toast}</View>;
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.trackBg }, flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 8, gap: 12 },
  headerSpacer: { width: 48, height: 48 }, iconButton: { width: 48, height: 48, borderRadius: 12, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard, alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1, alignItems: 'center' }, headerTitle: { color: C.trackText, fontWeight: '900', fontSize: 16 }, headerDog: { color: C.trackTextSec, fontSize: 12, marginTop: 2 },
  scroll: { padding: 16, gap: 14, paddingBottom: 40 },
  muted: { color: C.trackTextSec, fontSize: 13, lineHeight: 19, textAlign: 'left' },
  multiline: { minHeight: 72 },
  sheet: { paddingHorizontal: 16, paddingBottom: 16, gap: 12 },
  conflictField: { gap: 8 },
  conflictLabel: { color: C.trackText, fontWeight: '700', fontSize: 14 },
  option: { borderWidth: 1, borderColor: C.trackBorder, borderRadius: 12, padding: 12, backgroundColor: C.trackCard, gap: 4 },
  optionActive: { borderWidth: 2, borderColor: C.trackPrimary },
  optionLabel: { color: C.trackTextSec, fontSize: 12, fontWeight: '700' },
  optionLabelActive: { color: C.trackPrimary },
  optionValue: { color: C.trackText, fontSize: 14, lineHeight: 20 },
  sheetActions: { gap: 10 },
});
