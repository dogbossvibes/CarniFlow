import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, Switch, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import { useToast } from '@/components/ui/Toast';
import { ContactScreenHeader } from '@/features/contacts/ContactScreenHeader';
import { contactStyles as cs, initial } from '@/features/contacts/contactStyles';
import { useBadges } from '@/features/badges/useBadges';
import { useCommunityT } from '@/features/community/i18n';
import { badgeSnapshot, PROFILE_FIELDS, type ProfileField, type ProfileSettings } from '@/features/community/model';
import { useDogs } from '@/hooks/useDogs';
import { useSession } from '@/hooks/useSession';
import { useTrainingFeed } from '@/hooks/useTrainingFeed';
import { getOwnProfileSettings, saveOwnProfileSettings } from '@/services/communityService';
import { ProfileAvatar } from '@/features/community/ProfileAvatar';
import { useProfilePhoto } from '@/features/community/useProfilePhotos';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

type IconName = React.ComponentProps<typeof Ionicons>['name'];
const ICONS: Record<ProfileField, IconName> = {
  groups: 'people-outline', sparten: 'apps-outline', dogs: 'paw-outline', badges: 'ribbon-outline', exams: 'school-outline',
};

// Mein Profil: pro Bereich ein Schalter, Standard aus. Jede Änderung wird sofort
// gespeichert. Abzeichen werden in der App berechnet und beim Speichern bzw.
// beim Öffnen als Momentaufnahme mitgegeben.
export default function MyCommunityProfileScreen() {
  const router = useRouter();
  const t = useCommunityT();
  const { user } = useSession();
  const userId = user?.id ?? null;
  const { showToast, toast } = useToast();
  const { dogs } = useDogs();
  const { feed, loading: feedLoading } = useTrainingFeed();
  const dogIds = useMemo(() => dogs.map(d => d.id), [dogs]);
  const { summary } = useBadges({ feed, dogIds, dogs });
  const snapshot = useMemo(() => badgeSnapshot(summary.badges), [summary]);

  const [settings, setSettings] = useState<ProfileSettings | null>(null);
  const photo = useProfilePhoto(userId);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const refreshed = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    if (!userId) return;
    void getOwnProfileSettings(userId).then(value => {
      if (!alive.current) return;
      setSettings(value);
      setState(value ? 'ready' : 'error');
    });
  }, [userId]);

  // Sichtbare Abzeichen beim Öffnen einmal auffrischen, sobald der Feed da ist.
  useEffect(() => {
    if (!userId || !settings?.badges || feedLoading || refreshed.current) return;
    refreshed.current = true;
    void saveOwnProfileSettings(userId, settings, snapshot);
  }, [userId, settings, feedLoading, snapshot]);

  const toggle = async (field: ProfileField, value: boolean) => {
    if (!settings || !userId) return;
    const previous = settings;
    const next = { ...settings, [field]: value };
    setSettings(next);
    const ok = await saveOwnProfileSettings(userId, next, feedLoading ? null : snapshot);
    if (!ok && alive.current) { setSettings(previous); showToast(t('saveFailed')); }
  };

  return (
    <View style={cs.root}>
      <SafeAreaView edges={STACK_SCREEN_EDGES} style={cs.flex}>
        <ContactScreenHeader title={t('myTitle')} subtitle={t('mySubtitle')} />
        {state === 'loading' ? (
          <View style={cs.center}><ActivityIndicator size="large" color={C.trackPrimary} /></View>
        ) : state === 'error' || !settings ? (
          <View style={cs.center}><Text style={cs.error} accessibilityRole="alert">{t('loadFailed')}</Text></View>
        ) : (
          <ScrollView contentContainerStyle={cs.scroll}>
            <Text style={cs.hint}>{t('myIntro')}</Text>
            <AnyvoCard>
              <Text style={cs.section}>{t('photoTitle')}</Text>
              <TouchableOpacity style={cs.row} onPress={() => router.push('/edit-profile' as never)} accessibilityRole="button"
                accessibilityLabel={photo ? t('photoChange') : t('photoAdd')} testID="community-photo-row">
                <ProfileAvatar photo={photo} label={initial(user?.user_metadata?.full_name as string | undefined, null)} size={48}
                  style={{ borderWidth: 1, borderColor: C.trackPrimary }} />
                <View style={cs.rowText}>
                  <Text style={cs.rowTitle}>{photo ? t('photoChange') : t('photoAdd')}</Text>
                  <Text style={cs.rowSub}>{t('photoVisibility')}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={C.trackTextMut} accessible={false} />
              </TouchableOpacity>
            </AnyvoCard>
            <AnyvoCard>
              <Text style={cs.section}>{t('whoSees')}</Text>
              {PROFILE_FIELDS.map((field, index) => (
                <View key={field}>
                  {index > 0 && <View style={cs.divider} />}
                  <View style={cs.row}>
                    <Ionicons name={ICONS[field]} size={20} color={C.trackPrimary} accessible={false} />
                    <View style={cs.rowText}>
                      <Text style={cs.rowTitle}>{t(`field.${field}`)}</Text>
                      <Text style={cs.rowSub}>{t(`fieldSub.${field}`)}</Text>
                    </View>
                    <Switch value={settings[field]} onValueChange={v => { void toggle(field, v); }}
                      accessibilityLabel={t(`field.${field}`)} testID={`community-field-${field}`}
                      trackColor={{ false: C.trackCardAlt, true: C.trackPrimary }} thumbColor={C.trackText} />
                  </View>
                </View>
              ))}
            </AnyvoCard>
            <View style={[cs.row, { alignItems: 'flex-start' }]}>
              <Ionicons name="lock-closed-outline" size={18} color={C.trackTextMut} accessible={false} />
              <Text style={[cs.hint, cs.rowText]}>{t('never')}</Text>
            </View>
            {userId ? (
              <AnyvoButton label={t('preview')} variant="secondary" icon="eye-outline"
                onPress={() => router.push({ pathname: '/community/profile/[userId]', params: { userId } } as never)} />
            ) : null}
          </ScrollView>
        )}
      </SafeAreaView>
      {toast}
    </View>
  );
}
