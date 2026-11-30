import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import { Input } from '@/components/ui/Input';
import { KeyboardAwareScrollView } from '@/components/ui/KeyboardAwareScrollView';
import { useToast } from '@/components/ui/Toast';
import { useT, type TranslationKey } from '@/i18n';
import { useSession } from '@/lib/session-context';
import { getDogById } from '@/services/dogs';
import { getCommands } from '@/features/dogs/dogCommands';
import { CARE_FIELD_LIMITS, CARE_TEXT_FIELDS, loadDogCareProfile, normalizeCareInput, saveDogCareProfile, type CareTextField } from '@/services/dogCareService';

const FIELDS: { key: CareTextField; label: TranslationKey; placeholder: TranslationKey }[] = [
  { key: 'feeding', label: 'care.feeding', placeholder: 'care.feedingPlaceholder' },
  { key: 'daily_routine', label: 'care.routine', placeholder: 'care.routinePlaceholder' },
  { key: 'good_to_know', label: 'care.goodToKnow', placeholder: 'care.goodToKnowPlaceholder' },
  { key: 'emergency_contact', label: 'care.emergencyContact', placeholder: 'care.emergencyContactPlaceholder' },
  { key: 'emergency_vet', label: 'care.emergencyVet', placeholder: 'care.emergencyVetPlaceholder' },
];
const EMPTY = (): Record<CareTextField, string> => Object.fromEntries(CARE_TEXT_FIELDS.map(field => [field, ''])) as Record<CareTextField, string>;

// Betreuungs-Steckbrief (30.11.2026). Speichern ist erst nach erfolgreichem
// Laden möglich, damit ein Ladefehler nie einen bestehenden Steckbrief leert.
export default function DogCareProfileRoute() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const dogId = typeof id === 'string' ? id : '';
  const { user } = useSession();
  const { t } = useT();
  const { showToast, toast } = useToast();
  const [values, setValues] = useState<Record<CareTextField, string>>(EMPTY);
  const [dogName, setDogName] = useState('');
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'notOwner'>('loading');
  const [saving, setSaving] = useState(false);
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
      setState('ready');
    } catch { if (run === generation.current) setState('error'); }
  }, [dogId, user]);

  // Nur laden, solange noch nichts geladen ist: ein erneuter Fokus überschreibt nie Eingaben.
  useFocusEffect(useCallback(() => { if (state === 'loading') void load(); }, [load, state]));
  useEffect(() => () => { generation.current += 1; }, []);

  const save = async () => {
    if (state !== 'ready' || saving) return;
    setSaving(true);
    // Kommandos nur lesen und als Kopie mitgeben; die lokale Liste bleibt unverändert.
    const commands = await getCommands(dogId).catch(() => undefined);
    const result = await saveDogCareProfile(dogId, normalizeCareInput(values), commands);
    setSaving(false);
    if (result.error) { showToast(t('care.saveFailed')); return; }
    showToast(t('care.saved'));
  };

  return <View style={s.root}><SafeAreaView edges={['top', 'bottom']} style={s.flex}>
    <View style={s.header}>
      <TouchableOpacity style={s.iconButton} onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={t('common.back')}><Ionicons name="chevron-back" size={20} color={C.trackText} /></TouchableOpacity>
      <View style={s.headerText}><Text style={s.headerTitle}>{t('care.profileTitle')}</Text>{dogName ? <Text style={s.headerDog}>{dogName}</Text> : null}</View>
      <View style={s.iconButton} />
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
        </AnyvoCard>)}
        <AnyvoButton label={t('care.save')} icon="checkmark" onPress={() => void save()} loading={saving} />
      </KeyboardAwareScrollView>}
  </SafeAreaView>{toast}</View>;
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.trackBg }, flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 8, gap: 12 },
  iconButton: { width: 48, height: 48, borderRadius: 12, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard, alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1, alignItems: 'center' }, headerTitle: { color: C.trackText, fontWeight: '900', fontSize: 16 }, headerDog: { color: C.trackTextSec, fontSize: 12, marginTop: 2 },
  scroll: { padding: 16, gap: 14, paddingBottom: 40 },
  muted: { color: C.trackTextSec, fontSize: 13, lineHeight: 19, textAlign: 'left' },
  multiline: { minHeight: 72 },
});
