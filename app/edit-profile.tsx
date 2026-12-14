import { KeyboardAwareScrollView as ScrollView } from '@/components/ui/KeyboardAwareScrollView';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { Input } from '@/components/ui/Input';
import { useSession } from '@/hooks/useSession';
import { useProfile } from '@/hooks/useProfile';
import { queryClient } from '@/lib/queryClient';
import { checkUsernameAvailable, mapUsernameCheckResult, updateDisplayName, updatePhoneNumber, updateUsername, validateUsername } from '@/services/profileService';
import type { UsernameValidationError } from '@/services/profileService';
import { useT, type TranslationKey } from '@/i18n';
import { haptic } from '@/lib/haptics';
import { AnyvoActionMenu, type AnyvoMenuAction } from '@/components/ui/AnyvoActionMenu';
import { useToast } from '@/components/ui/Toast';
import { useCommunityT } from '@/features/community/i18n';
import { ProfileAvatar } from '@/features/community/ProfileAvatar';
import { invalidateProfilePhotos, useProfilePhoto } from '@/features/community/useProfilePhotos';
import { cleanupOwnPhotoFiles, clearOwnProfilePhoto, setOwnProfilePhoto } from '@/services/profilePhotoService';
import { hasCameraUsage } from '@/modules/anyvo-session-activity';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

const PROVIDER_LABEL: Record<string, string> = { apple: 'Apple', google: 'Google' };

// Validierungsfehler (services/profileService.ts) → i18n-Key.
const USERNAME_ERROR_KEY: Record<UsernameValidationError, TranslationKey> = {
  too_short: 'profile.usernameTooShort',
  too_long:  'profile.usernameTooLong',
  invalid:   'profile.usernameInvalid',
  reserved:  'profile.usernameReserved',
};

type UsernameStatus =
  | { state: 'idle' | 'checking' | 'available' }
  | { state: 'error'; errorKey: TranslationKey };

export default function EditProfileScreen() {
  const router = useRouter();
  const { session } = useSession();
  const { t } = useT();
  const user = session?.user;
  const { profile } = useProfile();

  // Anmelde-Anbieter: E-Mail/Passwort vs. OAuth (Apple/Google).
  const provider = (user?.app_metadata?.provider as string | undefined) ?? 'email';
  const isPasswordAccount = provider === 'email';
  const providerLabel = PROVIDER_LABEL[provider] ?? provider;

  const [name, setName] = useState<string>(user?.user_metadata?.full_name ?? '');
  const [savingName, setSavingName] = useState(false);

  // Benutzername (T-43): null = noch nicht hydriert (Profil-Cache).
  const [username, setUsername] = useState<string | null>(null);
  const [phoneNumber, setPhoneNumber] = useState<string | null>(null);
  const [usernameStatus, setUsernameStatus] = useState<UsernameStatus>({ state: 'idle' });

  const currentEmail = user?.email ?? '';
  const initialen = (name.trim() || currentEmail).split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2);

  // Profilbild (Anyvis): sofort gespeichert, unabhängig von «Speichern».
  const tc = useCommunityT();
  const { showToast, toast } = useToast();
  const photo = useProfilePhoto(user?.id);
  const [photoMenu, setPhotoMenu] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  // Ältere Builds (iOS 60, Android 53/54) haben keine Kamera-Erlaubnis: dort nur Mediathek.
  const cameraAvailable = useMemo(() => hasCameraUsage(), []);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  // Liegengebliebene alte Dateien (z. B. nach abgeschlossener Meldung) aufräumen.
  const cleaned = useRef(false);
  useEffect(() => {
    if (!user?.id || cleaned.current) return;
    cleaned.current = true;
    void cleanupOwnPhotoFiles(user.id);
  }, [user?.id]);

  const pickPhoto = async () => {
    if (!user || photoBusy) return;
    // Android: System Photo Picker (kein READ_MEDIA nötig). iOS: Erlaubnis wie bei Hundefotos.
    if (Platform.OS !== 'android') {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') { Alert.alert(tc('photoTitle'), tc('photoPermission')); return; }
    }
    let result: ImagePicker.ImagePickerResult;
    try {
      result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.9, exif: false,
      });
    } catch {
      haptic.error();
      if (alive.current) Alert.alert(tc('photoTitle'), tc('photoFailed'));
      return;
    }
    await savePhoto(result.canceled ? null : result.assets[0]);
  };

  // Kamera: nur in Builds mit Kamera-Erlaubnis (siehe cameraAvailable). Bild geht direkt
  // in den Zuschnitt und wird wie ein Mediathek-Bild gespeichert, nicht in die Fotos-App.
  const takePhoto = async () => {
    if (!user || photoBusy) return;
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') { Alert.alert(tc('photoTitle'), tc('photoCameraPermission')); return; }
    let result: ImagePicker.ImagePickerResult;
    try {
      result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.9, exif: false,
        cameraType: ImagePicker.CameraType.front,
      });
    } catch {
      // z. B. Gerät ohne Kamera (Simulator) oder Kamera belegt
      haptic.error();
      if (alive.current) Alert.alert(tc('photoTitle'), tc('photoFailed'));
      return;
    }
    await savePhoto(result.canceled ? null : result.assets[0]);
  };

  const savePhoto = async (asset: ImagePicker.ImagePickerAsset | null | undefined) => {
    if (!user || !asset) return;
    setPhotoBusy(true);
    try {
      await setOwnProfilePhoto(user.id, { uri: asset.uri, width: asset.width, height: asset.height });
      await invalidateProfilePhotos();
      haptic.success();
      if (alive.current) showToast(tc('photoSaved'));
    } catch {
      haptic.error();
      if (alive.current) Alert.alert(tc('photoTitle'), tc('photoFailed'));
    } finally {
      if (alive.current) setPhotoBusy(false);
    }
  };

  const removePhoto = () => {
    if (!user || photoBusy) return;
    Alert.alert(tc('photoRemoveTitle'), tc('photoRemoveBody'), [
      { text: tc('photoCancel'), style: 'cancel' },
      { text: tc('photoRemoveConfirm'), style: 'destructive', onPress: () => {
        setPhotoBusy(true);
        void clearOwnProfilePhoto(user.id)
          .then(async () => { await invalidateProfilePhotos(); haptic.success(); if (alive.current) showToast(tc('photoRemoved')); })
          .catch(() => { haptic.error(); if (alive.current) Alert.alert(tc('photoTitle'), tc('photoFailed')); })
          .finally(() => { if (alive.current) setPhotoBusy(false); });
      } },
    ]);
  };

  // Das Blatt schliesst zuerst; der Foto-Dialog öffnet erst danach (iOS zeigt
  // sonst zwei Fenster gleichzeitig nicht an).
  const photoActions: AnyvoMenuAction[] = [
    ...(cameraAvailable ? [{ key: 'take', label: tc('photoTake'), icon: 'camera-outline' as const,
      onPress: () => { setTimeout(() => { void takePhoto(); }, 400); } }] : []),
    { key: 'pick', label: tc('photoPick'), icon: 'images-outline', onPress: () => { setTimeout(() => { void pickPhoto(); }, 400); } },
    ...(photo ? [{ key: 'remove', label: tc('photoRemove'), icon: 'trash-outline' as const, destructive: true,
      onPress: () => { setTimeout(removePhoto, 400); } }] : []),
  ];

  // Hydrieren aus dem Profil-Cache (einmalig).
  useEffect(() => {
    if (username === null && profile !== undefined) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- vorbestehend seit Production 2f7a1e7f; Logik bewusst unverändert
      setUsername(profile?.username ?? '');
    }
    if (phoneNumber === null && profile !== undefined) {
      setPhoneNumber(profile?.phone_number ?? '');
    }
  }, [phoneNumber, profile, username]);

  // Verfügbarkeitscheck (debounced 400 ms) bei Eingabe — nie für den eigenen Namen.
  useEffect(() => {
    if (username === null) return;
    const res = validateUsername(username);
    if (!res.ok) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- vorbestehend seit Production 2f7a1e7f; Logik bewusst unverändert
      setUsernameStatus({ state: 'error', errorKey: USERNAME_ERROR_KEY[res.error] });
      return;
    }
    if (res.username === null) { setUsernameStatus({ state: 'idle' }); return; }
    if (res.username === (profile?.username ?? null)) { setUsernameStatus({ state: 'idle' }); return; }
    let cancelled = false;
    setUsernameStatus({ state: 'checking' });
    const timer = setTimeout(() => {
      checkUsernameAvailable(res.username!).then(({ data, error }) => {
        if (cancelled) return;
        const status = mapUsernameCheckResult(data, error);
        if (status === 'check_failed') {
          if (__DEV__) {
            console.warn('[profileService] check_username_available fehlgeschlagen', {
              rpc: 'check_username_available',
              candidate: res.username,
              code: error?.code,
              message: error?.message,
              details: error?.details,
              hint: error?.hint,
            });
          }
          setUsernameStatus({ state: 'error', errorKey: 'profile.usernameCheckFailed' });
          return;
        }
        setUsernameStatus(status === 'available' ? { state: 'available' } : { state: 'error', errorKey: 'profile.usernameTaken' });
      });
    }, 400);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [username, profile]);

  const speichernName = async () => {
    if (!user) return;
    if (!name.trim()) { Alert.alert(t('profile.nameMissingTitle'), t('profile.nameMissingBody')); return; }
    if (username === null || phoneNumber === null) return;
    const phone = phoneNumber;
    const res = validateUsername(username);
    if (!res.ok) { Alert.alert(t('common.error'), t(USERNAME_ERROR_KEY[res.error])); return; }
    setSavingName(true);
    const { error } = await updateDisplayName(user.id, name);
    if (!error && res.username !== (profile?.username ?? null)) {
      const { error: uerr, taken } = await updateUsername(user.id, res.username);
      if (uerr) {
        setSavingName(false);
        haptic.error();
        Alert.alert(t('common.error'), taken ? t('profile.usernameTaken') : t('profile.saveFailed'));
        return;
      }
    }
    if (!error) {
      const { error: phoneError } = await updatePhoneNumber(user.id, phone);
      if (phoneError) {
        setSavingName(false);
        haptic.error();
        Alert.alert(t('common.error'), t('profile.saveFailed'));
        return;
      }
    }
    setSavingName(false);
    if (error) { haptic.error(); Alert.alert(t('common.error'), t('profile.saveFailed')); return; }
    haptic.success();
    queryClient.invalidateQueries({ queryKey: ['profile'] });
    router.back();
  };

  return (
    <SafeAreaView style={s.safe} edges={STACK_SCREEN_EDGES}>
      <View style={s.header}>
        <TouchableOpacity style={s.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.headerSub}>{t('profile.secAccount')}</Text>
          <Text style={s.headerTitle}>{t('profile.editProfile')}</Text>
        </View>
        <TouchableOpacity style={[s.saveBtn, savingName && { opacity: 0.5 }]} onPress={speichernName} disabled={savingName} activeOpacity={0.8}>
          {savingName ? <ActivityIndicator color={C.accentText} size="small" /> : <Text style={s.saveTxt}>{t('common.save')}</Text>}
        </TouchableOpacity>
      </View>

      <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="on-drag" contentContainerStyle={s.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <TouchableOpacity style={s.avatarWrap} onPress={() => setPhotoMenu(true)} disabled={photoBusy} activeOpacity={0.8}
          accessibilityRole="button" accessibilityLabel={photo ? tc('photoChange') : tc('photoAdd')} testID="edit-profile-photo">
          <ProfileAvatar photo={photo} label={initialen || '?'} size={84} color={C.accent} backgroundColor={C.accentDim}
            style={photo ? s.avatarPhoto : s.avatarKreis} textSize={30} />
          <View style={s.camBadge}>
            {photoBusy ? <ActivityIndicator size="small" color={C.accentText} /> : <Ionicons name="camera" size={14} color={C.accentText} />}
          </View>
        </TouchableOpacity>
        <Text style={s.photoLink} onPress={photoBusy ? undefined : () => setPhotoMenu(true)} suppressHighlighting
          accessible={false} testID="edit-profile-photo-link">{photo ? tc('photoChange') : tc('photoAdd')}</Text>
        <Text style={s.photoHint}>{tc('photoVisibility')}</Text>

        <Input label={t('profile.name')} placeholder={t('profile.namePlaceholder')} value={name} onChangeText={setName} autoCapitalize="words" />

        <View style={{ height: 12 }} />
        <Input
          label={t('profile.username')}
          placeholder={t('profile.usernamePlaceholder')}
          value={username ?? ''}
          onChangeText={setUsername}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={24}
        />
        {usernameStatus.state === 'checking' ? (
          <View style={s.usernameRow}>
            <ActivityIndicator size="small" color={C.subtle} />
            <Text style={s.usernameHint}>{t('common.loading')}</Text>
          </View>
        ) : usernameStatus.state === 'available' ? (
          <Text style={s.usernameOk}>{t('profile.usernameAvailable')}</Text>
        ) : usernameStatus.state === 'error' ? (
          <Text style={s.usernameErr}>{t(usernameStatus.errorKey)}</Text>
        ) : null}
        <Text style={s.hint}>{t('profile.usernameHelp')}</Text>

        <View style={{ height: 12 }} />
        <Input
          label={t('profile.phone')}
          placeholder={t('profile.phonePlaceholder')}
          value={phoneNumber ?? ''}
          onChangeText={setPhoneNumber}
          keyboardType="phone-pad"
          autoComplete="tel"
        />
        <Text style={s.hint}>{t('profile.phoneHelp')}</Text>

        {/* E-Mail (nur Anzeige) */}
        <Text style={s.label}>{t('auth.email').toUpperCase()}</Text>
        <View style={s.readonly}>
          <Text style={s.readonlyTxt}>{currentEmail || '—'}</Text>
          <Ionicons name="lock-closed" size={14} color={C.subtle} />
        </View>
        <Text style={s.hint}>
          {isPasswordAccount
            ? t('profile.emailPasswordHint')
            : t('profile.oauthEmailHint', { provider: providerLabel })}
        </Text>

        <TouchableOpacity style={s.actionBtn} onPress={() => router.push('/account-security' as never)} activeOpacity={0.8}>
          <Text style={s.actionTxt}>{t('profile.accountSecurity')}</Text>
        </TouchableOpacity>

        <View style={{ height: 40 }} />
      </ScrollView>
      <AnyvoActionMenu visible={photoMenu} onClose={() => setPhotoMenu(false)} title={tc('photoTitle')} message={tc('photoRules')} actions={photoActions} />
      {toast}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe:   { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16 },
  backBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  headerSub:   { fontSize: 9, color: C.muted, fontWeight: '700', letterSpacing: 2, marginBottom: 2 },
  headerTitle: { fontSize: 22, color: C.white, fontWeight: '900', letterSpacing: -0.4 },
  saveBtn: { height: 38, paddingHorizontal: 16, borderRadius: 12, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  saveTxt: { fontSize: 14, color: C.accentText, fontWeight: '800' },

  content: { paddingHorizontal: 20, paddingTop: 4 },
  avatarWrap:  { alignSelf: 'center', marginBottom: 8 },
  avatarKreis: { borderWidth: 1, borderColor: C.accentMid },
  avatarPhoto: { borderWidth: 2, borderColor: C.accent },
  camBadge:    { position: 'absolute', right: -2, bottom: 0, width: 30, height: 30, borderRadius: 15, backgroundColor: C.accent, borderWidth: 3, borderColor: C.bg, alignItems: 'center', justifyContent: 'center' },
  photoLink:   { textAlign: 'center', fontSize: 13, color: C.accent, fontWeight: '800' },
  photoHint:   { textAlign: 'center', fontSize: 12, color: C.subtle, marginTop: 4, marginBottom: 20, lineHeight: 17, paddingHorizontal: 12 },

  label:   { fontSize: 10, color: C.muted, fontWeight: '700', letterSpacing: 1.5, marginTop: 22, marginBottom: 10 },
  readonly: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: C.cardAlt, borderRadius: 12, borderWidth: 1, borderColor: C.border, paddingHorizontal: 14, paddingVertical: 13 },
  readonlyTxt: { fontSize: 15, color: C.muted },
  actionBtn: { marginTop: 12, height: 46, borderRadius: 12, borderWidth: 1, borderColor: C.borderLight, backgroundColor: C.cardAlt, alignItems: 'center', justifyContent: 'center' },
  actionTxt: { fontSize: 14, color: C.white, fontWeight: '800' },
  hint:    { fontSize: 12, color: C.subtle, marginTop: 8, lineHeight: 17 },
  usernameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  usernameHint:{ fontSize: 12, color: C.subtle, marginLeft: 4 },
  usernameOk:  { fontSize: 12, color: C.accent, fontWeight: '700', marginTop: 8 },
  usernameErr: { fontSize: 12, color: C.danger, fontWeight: '700', marginTop: 8 },
});
