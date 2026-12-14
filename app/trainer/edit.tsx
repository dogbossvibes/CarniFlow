import { KeyboardAwareScrollView as ScrollView } from '@/components/ui/KeyboardAwareScrollView';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Share,
  StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import { useSession } from '@/hooks/useSession';
import { useCapabilities } from '@/hooks/useCapabilities';
import { getMyTrainerProfile, createTrainerProfile, trainerInviteLink, updateTrainerProfile } from '@/services/trainerService';
import { queryClient } from '@/lib/queryClient';
import { tapHaptic, successHaptic } from '@/lib/haptics';
import type { TrainerProfile } from '@/types/trainer';
import { useT } from '@/i18n';
import { TrainerSearchSwitch } from '@/features/trainer-hub/TrainerSearchSwitch';
import { AddressInput } from '@/features/address-search/AddressInput';
import { KEYBOARD_AVOIDING_BEHAVIOR, STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

export default function TrainerEditScreen() {
  const router = useRouter();
  const { t } = useT();
  const { session } = useSession();
  const { isTrainerModule, loading: capLoading } = useCapabilities();

  const [existing, setExisting] = useState<TrainerProfile | null>(null);
  const [loading, setLoading]   = useState(true);
  const [bio, setBio]           = useState('');
  const [location, setLocation] = useState('');
  const [website, setWebsite]   = useState('');
  const [specials, setSpecials] = useState('');   // kommagetrennt
  const [saving, setSaving]     = useState(false);

  useEffect(() => {
    (async () => {
      if (!session?.user.id) { setLoading(false); return; }
      const { data } = await getMyTrainerProfile(session.user.id);
      if (data) {
        const tp = data as TrainerProfile;
        setExisting(tp);
        setBio(tp.bio ?? ''); setLocation(tp.location ?? ''); setWebsite(tp.website ?? '');
        setSpecials((tp.specialties ?? []).join(', '));
      }
      setLoading(false);
    })();
  }, [session?.user.id]);

  // BE A TRAINER (professionelles Profil anlegen) erfordert trainer_module —
  // anders als CONNECT WITH A TRAINER (app/trainer/index.tsx, ungegatet).
  // Bestehende Trainer:innen dürfen ihr Profil weiter bearbeiten, auch falls
  // das Abo zwischenzeitlich inkonsistent geladen wird — nur die NEU-Anlage
  // ohne trainer_module wird auf Premium geleitet.
  useEffect(() => {
    if (!capLoading && !loading && !isTrainerModule && !existing) router.replace('/premium' as never);
  }, [capLoading, loading, isTrainerModule, existing, router]);

  const speichern = async () => {
    if (!session?.user.id) return;
    setSaving(true);
    const payload = {
      bio:         bio.trim() || null,
      location:    location.trim() || null,
      website:     website.trim() || null,
      specialties: specials.split(',').map(s => s.trim()).filter(Boolean),
    };
    const wasExisting = !!existing;
    const { data, error } = existing
      ? await updateTrainerProfile(session.user.id, payload)
      : await createTrainerProfile(session.user.id, payload);
    setSaving(false);
    if (error) { Alert.alert(t('common.error'), error.message ?? t('trainer.saveError')); return; }
    if (data) setExisting(data as TrainerProfile);
    successHaptic();
    queryClient.invalidateQueries({ queryKey: ['trainerProfile'] });
    queryClient.invalidateQueries({ queryKey: ['profile'] });   // Rolle → Tab-Layout aktualisieren
    queryClient.invalidateQueries({ queryKey: ['connections'] });
    if (wasExisting) router.back();
  };

  if (loading || capLoading) return <View style={s.center}><ActivityIndicator color={C.accent} size="large" /></View>;
  if (!isTrainerModule && !existing) return null;

  return (
    <SafeAreaView style={s.safe} edges={STACK_SCREEN_EDGES}>
      <View style={s.header}>
        <TouchableOpacity style={s.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <View>
          <Text style={s.eyebrow}>{existing ? t('trainer.profileEyebrow') : t('trainer.becomeEyebrow')}</Text>
          <Text style={s.title}>{existing ? t('trainer.editProfile') : t('trainer.createProfile')}</Text>
        </View>
      </View>

      <KeyboardAvoidingView style={s.flex} behavior={KEYBOARD_AVOIDING_BEHAVIOR}>
        <ScrollView style={s.flex} contentContainerStyle={s.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          {existing && (
            <View style={s.codeCard}>
              <View>
                <Text style={s.codeLabel}>{t('trainer.yourCode')}</Text>
                <Text style={s.codeVal}>{existing.code}</Text>
              </View>
              <View style={s.codeActions}>
                <TouchableOpacity
                  style={s.iconBtn}
                  onPress={() => { tapHaptic(); Clipboard.setStringAsync(existing.code); Alert.alert(t('trainer.copiedTitle'), t('trainer.copiedBody', { code: existing.code })); }}
                  activeOpacity={0.8}
                >
                  <Ionicons name="copy-outline" size={19} color={C.accent} />
                </TouchableOpacity>
                <TouchableOpacity
                  style={s.iconBtn}
                  onPress={() => Share.share({ message: t('trainer.shareInviteMessage', { link: trainerInviteLink(existing.code), code: existing.code }) })}
                  activeOpacity={0.8}
                >
                  <Ionicons name="share-outline" size={19} color={C.accent} />
                </TouchableOpacity>
              </View>
            </View>
          )}

          <Text style={s.label}>{t('trainer.aboutYou')}</Text>
          <TextInput style={s.textarea} placeholder={t('trainer.bioPlaceholder')} placeholderTextColor={C.placeholder} value={bio} onChangeText={setBio} multiline />

          <Text style={s.label}>{t('trainer.specialties')}</Text>
          <TextInput style={s.input} placeholder={t('trainer.specialtiesPlaceholder')} placeholderTextColor={C.placeholder} value={specials} onChangeText={setSpecials} />

          <Text style={s.label}>{t('trainer.location')}</Text>
          <AddressInput mode="locality" style={s.input} placeholder={t('trainer.locationPlaceholder')} placeholderTextColor={C.placeholder} value={location} onChangeText={setLocation} accessibilityLabel={t('trainer.location')} testID="trainer-location" />

          <Text style={s.label}>{t('trainer.website')}</Text>
          <TextInput style={s.input} placeholder="https://…" placeholderTextColor={C.placeholder} value={website} onChangeText={setWebsite} autoCapitalize="none" keyboardType="url" />

          {existing && session?.user.id ? <TrainerSearchSwitch userId={session.user.id} /> : null}

          <AnimatedPressable style={[s.saveBtn, saving && { opacity: 0.5 }]} scale={0.97} disabled={saving} onPress={speichern}>
            <LinearGradient colors={['#00FFCC', '#00FFCC']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
            <Ionicons name="checkmark-circle" size={22} color={C.accentText} />
            <Text style={s.saveTxt}>{saving ? t('trainer.saving') : existing ? t('common.save') : t('trainer.becomeTrainer')}</Text>
          </AnimatedPressable>
          <View style={{ height: 40 }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe:   { flex: 1, backgroundColor: C.bg },
  flex:   { flex: 1 },
  center: { flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16 },
  backBtn:{ width: 38, height: 38, borderRadius: 12, backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  eyebrow:{ fontSize: 9, color: C.muted, fontWeight: '700', letterSpacing: 2, marginBottom: 2 },
  title:  { fontSize: 22, color: C.white, fontWeight: '900', letterSpacing: -0.4 },

  content: { paddingHorizontal: 20, paddingTop: 4 },

  codeCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.accent, padding: 18, marginBottom: 8 },
  codeLabel:{ fontSize: 9, color: C.muted, fontWeight: '700', letterSpacing: 2, marginBottom: 4 },
  codeVal:  { fontSize: 26, color: C.white, fontWeight: '900', letterSpacing: 4 },
  codeActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },

  label:   { fontSize: 10, color: C.muted, fontWeight: '700', letterSpacing: 1.5, marginBottom: 10, marginTop: 20 },
  input:   { backgroundColor: C.input, borderRadius: 14, borderWidth: 1, borderColor: C.border, color: C.white, fontSize: 15, paddingHorizontal: 14, paddingVertical: 13 },
  textarea:{ backgroundColor: C.input, borderRadius: 16, borderWidth: 1, borderColor: C.border, color: C.white, fontSize: 14, padding: 14, minHeight: 90, textAlignVertical: 'top' },

  saveBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, height: 58, borderRadius: 20, overflow: 'hidden', marginTop: 30 },
  saveTxt: { fontSize: 16, color: C.accentText, fontWeight: '900', letterSpacing: 0.3 },
});
