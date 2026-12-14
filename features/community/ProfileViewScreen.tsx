import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { sparteStil } from '@/constants/spartenStil';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import { ContactScreenHeader } from '@/features/contacts/ContactScreenHeader';
import { contactStyles as cs } from '@/features/contacts/contactStyles';
import { BADGES } from '@/features/badges/model';
import { useBadgeT } from '@/features/badges/components';
import { nameKey } from '@/features/badges/i18n';
import { formatDate } from '@/i18n/format';
import { viewCommunityProfile } from '@/services/communityService';
import { useCommunityT } from './i18n';
import { ProfileAvatar } from './ProfileAvatar';
import { useProfilePhoto } from './useProfilePhotos';
import { initialOf, profileHasContent, sparteKeyOf, type CommunityProfileView } from './model';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

type IconName = React.ComponentProps<typeof Ionicons>['name'];
const BADGE_ICON = new Map<string, IconName>(BADGES.map(b => [b.id, b.icon as IconName]));
const ROMAN = ['', 'I', 'II', 'III'];

function dateOf(iso: string): string {
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  return Number.isFinite(d.getTime()) ? formatDate(d) : iso;
}

export function ProfileViewScreen({ userId, fallbackName, connectionId }: {
  userId: string; fallbackName?: string; connectionId?: string;
}) {
  const router = useRouter();
  const t = useCommunityT();
  const tb = useBadgeT();
  const [profile, setProfile] = useState<CommunityProfileView | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'hidden' | 'error'>('loading');
  const photo = useProfilePhoto(userId);
  const [zoom, setZoom] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(async () => {
    const { profile: p, error } = await viewCommunityProfile(userId);
    if (!alive.current) return;
    setProfile(p);
    setState(error ? 'error' : p ? 'ready' : 'hidden');
  }, [userId]);
  useEffect(() => { void load(); }, [load]);

  const name = profile?.name ?? fallbackName ?? null;
  const shownName = name ?? (profile?.username ? `@${profile.username}` : t('someone'));

  const openReport = () => router.push({ pathname: '/community/report', params: { userId, name: shownName, hasPhoto: photo ? '1' : '' } } as never);

  return (
    <View style={cs.root}>
      <SafeAreaView edges={STACK_SCREEN_EDGES} style={cs.flex}>
        <ContactScreenHeader title={profile?.isSelf ? t('profileSelf') : t('profileTitle')}
          subtitle={profile?.isSelf ? t('mySubtitle') : t('profileSubtitle')} />
        {state === 'loading' ? (
          <View style={cs.center}><ActivityIndicator size="large" color={C.trackPrimary} /></View>
        ) : state === 'error' ? (
          <View style={cs.center}>
            <Text style={cs.error} accessibilityRole="alert">{t('profileLoadFailed')}</Text>
            <AnyvoButton label={t('retry')} variant="secondary" onPress={() => { setState('loading'); void load(); }} />
          </View>
        ) : state === 'hidden' || !profile ? (
          <View style={cs.center}>
            <Ionicons name="lock-closed-outline" size={32} color={C.trackTextMut} accessible={false} />
            <Text style={cs.error}>{t('profileUnavailable')}</Text>
            <Text style={[cs.hint, { textAlign: 'center' }]}>{t('profileUnavailableBody')}</Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={cs.scroll}>
            {profile.isSelf ? <Text style={cs.hint}>{t('profileSelfHint')}</Text> : null}
            <View style={s.hero}>
              <Pressable onPress={() => setZoom(true)} disabled={!photo} accessibilityRole={photo ? 'imagebutton' : undefined}
                accessibilityLabel={photo ? t('photoOpen', { name: shownName }) : undefined} testID="profile-photo">
                <ProfileAvatar photo={photo} label={initialOf(name, profile.username)} size={photo ? 104 : 64}
                  style={s.avatar} textSize={24} />
              </Pressable>
              <Text style={s.name} accessibilityRole="header">{shownName}</Text>
              {profile.username && name ? <Text style={s.username}>@{profile.username}</Text> : null}
              {profile.groups?.length ? (
                <View style={s.groupRow}>
                  {profile.groups.map(g => (
                    <View key={g} style={s.groupPill}>
                      <Ionicons name="people-outline" size={13} color={C.trackTextSec} accessible={false} />
                      <Text style={s.groupTxt} numberOfLines={1}>{g}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>

            {!profileHasContent(profile) ? (
              <AnyvoCard><Text style={cs.hint}>{t('profileEmpty', { name: shownName })}</Text></AnyvoCard>
            ) : null}

            {profile.sparten?.length ? (
              <AnyvoCard>
                <Text style={cs.section}>{t('sparten')}</Text>
                <View style={s.chips}>
                  {profile.sparten.map(sp => {
                    const stil = sparteStil(sparteKeyOf(sp));
                    return (
                      <View key={sp} style={[s.chip, { borderColor: stil.farbe }]}>
                        <Text style={[s.chipTxt, { color: stil.buchstabenFarbe }]}>{sp}</Text>
                      </View>
                    );
                  })}
                </View>
              </AnyvoCard>
            ) : null}

            {profile.dogs?.length ? (
              <AnyvoCard>
                <Text style={cs.section}>{t('dogs')}</Text>
                {profile.dogs.map((d, i) => (
                  <View key={`${d.name}-${i}`}>
                    {i > 0 && <View style={cs.divider} />}
                    <View style={cs.row}>
                      <Ionicons name="paw-outline" size={20} color={C.trackPrimary} accessible={false} />
                      <View style={cs.rowText}>
                        <Text style={cs.rowTitle}>{d.name}</Text>
                        <Text style={cs.rowSub}>
                          {[d.breed, d.birthYear ? t('bornIn', { year: d.birthYear }) : null, d.discipline].filter(Boolean).join(' · ')}
                        </Text>
                      </View>
                    </View>
                  </View>
                ))}
              </AnyvoCard>
            ) : null}

            {profile.badges?.length ? (
              <AnyvoCard>
                <Text style={cs.section}>{t('badges')}</Text>
                <View style={s.badges}>
                  {profile.badges.map(b => (
                    <View key={b.id} style={s.badge}
                      accessible accessibilityLabel={`${tb(nameKey(b.id))}, ${t('badgeTier', { tier: b.tier })}`}>
                      <Ionicons name={BADGE_ICON.get(b.id) ?? 'ribbon-outline'} size={20} color={b.tier === 3 ? C.sparteKarteUnterordnung : C.trackPrimary} />
                      <Text style={s.badgeTier}>{ROMAN[b.tier]}</Text>
                    </View>
                  ))}
                </View>
                {profile.badgesUpdatedAt ? <Text style={[cs.hint, { marginTop: 8 }]}>{t('badgesAsOf', { date: dateOf(profile.badgesUpdatedAt) })}</Text> : null}
              </AnyvoCard>
            ) : null}

            {profile.exams?.length ? (
              <AnyvoCard>
                <Text style={cs.section}>{t('exams')}</Text>
                {profile.exams.map((e, i) => (
                  <View key={`${e.type}-${e.date}-${i}`} style={[s.exam, i > 0 && s.examBorder]}>
                    <Text style={s.examTitle} numberOfLines={1}>
                      {[e.level ? `${e.type} ${e.level}` : e.type, e.dogName].filter(Boolean).join(' · ')}
                    </Text>
                    <Text style={s.examMeta}>
                      {[dateOf(e.date), e.points != null
                        ? (e.maxPoints != null ? t('pointsOf', { points: e.points, max: e.maxPoints }) : t('points', { points: e.points }))
                        : e.rating].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                ))}
              </AnyvoCard>
            ) : null}

            {!profile.isSelf ? (
              <View style={cs.actions}>
                {connectionId ? (
                  <AnyvoButton label={t('message')} icon="chatbubble-outline" style={s.flex1}
                    onPress={() => router.push(`/chat/${connectionId}?name=${encodeURIComponent(shownName)}` as never)} />
                ) : null}
                <AnyvoButton label={t('report')} icon="flag-outline" variant="secondary" style={s.flex1} onPress={openReport} />
              </View>
            ) : null}
          </ScrollView>
        )}
      </SafeAreaView>
      {photo ? (
        <Modal visible={zoom} transparent animationType="fade" onRequestClose={() => setZoom(false)}>
          <Pressable style={s.zoomBg} onPress={() => setZoom(false)} accessibilityRole="button" accessibilityLabel={t('photoClose')}>
            <Image source={{ uri: photo.uri, cacheKey: photo.cacheKey }} style={s.zoomImg} contentFit="contain"
              accessibilityIgnoresInvertColors />
          </Pressable>
        </Modal>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  flex1: { flex: 1 },
  hero: { alignItems: 'center', paddingVertical: 8 },
  avatar: { borderWidth: 2, borderColor: C.trackPrimary, marginBottom: 8 },
  zoomBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  zoomImg: { width: '100%', aspectRatio: 1, borderRadius: 16 },
  name: { color: C.trackText, fontSize: 20, fontWeight: '900' },
  username: { color: C.trackTextSec, fontSize: 13, marginTop: 2 },
  groupRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginTop: 8 },
  groupPill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20, backgroundColor: C.trackCardAlt, borderWidth: 1, borderColor: C.trackBorder, maxWidth: 260 },
  groupTxt: { color: C.trackText, fontSize: 12, fontWeight: '700' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20, borderWidth: 1, backgroundColor: C.trackCardAlt },
  chipTxt: { fontSize: 12, fontWeight: '800' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  badge: { width: 52, height: 52, borderRadius: 14, backgroundColor: C.accentDim, borderWidth: 1, borderColor: C.accentMid, alignItems: 'center', justifyContent: 'center', gap: 1 },
  badgeTier: { color: C.trackText, fontSize: 10, fontWeight: '900' },
  exam: { paddingVertical: 8 },
  examBorder: { borderTopWidth: 1, borderTopColor: C.trackBorder },
  examTitle: { color: C.trackText, fontSize: 14, fontWeight: '700' },
  examMeta: { color: C.trackTextSec, fontSize: 12, marginTop: 2 },
});
