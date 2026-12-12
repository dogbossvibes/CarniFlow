import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useT, type TranslationKey } from '@/i18n';
import { formatDate } from '@/i18n/format';
import { C } from '@/constants/colors';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { useSession } from '@/lib/session-context';
import { loadMySharesOverview, type ExpiredShare, type MyShareDog } from '@/services/myShares';
import { earliestExpiry, expiryBadge, isUrgent } from '@/features/dogs/sharing/expiry';
import type { HealthRolePreset } from '@/types/health';
import { styles } from './SharedDogsInbox';
import { Avatar, ListGroup, ListRow, Pill, SectionLabel, ui, useBadgeLabel } from './sharedListUi';

// Kurze Rollennamen für die Listenzeile. «Familie / Betreuung» wird hier zu
// «Familie», weil «Betreuung» eine eigene Rolle ist (12.12.2026).
const ROLE_LABELS: Record<HealthRolePreset, TranslationKey> = {
  vet: 'health.recordVet', trainer: 'doghub.tab.trainer', family: 'sharing.roleFamily', caregiver: 'health.uxCaregiver', guest: 'health.uxGuest', custom: 'health.uxCustom',
};

/** Was heute oder morgen endet und darum oben als Hinweis steht. */
type Urgent = { kind: 'card' | 'grant'; dogId: string; dogName: string; personName: string | null; expiresAt: string };

export function findUrgent(dogs: MyShareDog[], now = new Date()): Urgent | null {
  const all: Urgent[] = [];
  for (const dog of dogs) {
    if (dog.emergencyCard?.expiresAt) all.push({ kind: 'card', dogId: dog.dogId, dogName: dog.dogName, personName: null, expiresAt: dog.emergencyCard.expiresAt });
    for (const grant of dog.grants) {
      if (grant.status === 'active' && grant.expiresAt) all.push({ kind: 'grant', dogId: dog.dogId, dogName: dog.dogName, personName: grant.personName, expiresAt: grant.expiresAt });
    }
  }
  return all.filter(item => isUrgent(expiryBadge(item.expiresAt, now)))
    .sort((a, b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt))[0] ?? null;
}

/** Zahl «aktiv» wie bisher: laufende Freigaben plus aktive Notfallkarten. */
export function activeShareCount(dogs: MyShareDog[]): number {
  return dogs.reduce((sum, dog) => sum + dog.grants.filter(g => g.status === 'active').length + (dog.emergencyCard ? 1 : 0), 0);
}

/** «Ich teile»: eigene Hunde mit laufenden oder geplanten Freigaben, eine Zeile pro Hund. */
export function MySharesSection({ refreshKey = 0, onCount }: { refreshKey?: number; onCount?: (count: number | null) => void }) {
  const { t } = useT();
  const badgeLabel = useBadgeLabel();
  const router = useRouter();
  const { user } = useSession();
  const [state, setState] = useState<{ account: string; dogs: MyShareDog[]; expired: ExpiredShare[]; error: boolean; loading: boolean }>({ account: '', dogs: [], expired: [], error: false, loading: true });
  const [showExpired, setShowExpired] = useState(false);
  const run = useRef(0);
  const account = user?.id ?? '';
  const load = useCallback(() => {
    if (!account) return;
    const id = ++run.current;
    loadMySharesOverview()
      .then(({ dogs, expired }) => { if (id === run.current) setState({ account, dogs, expired, error: false, loading: false }); })
      .catch(() => { if (id === run.current) setState({ account, dogs: [], expired: [], error: true, loading: false }); });
  }, [account]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => { if (refreshKey) load(); }, [refreshKey, load]);
  useEffect(() => () => { run.current += 1; }, []);
  const current = state.account === account ? state : { account, dogs: [], expired: [], error: false, loading: true };
  const count = activeShareCount(current.dogs);
  const known = !current.loading && !current.error;
  useEffect(() => { onCount?.(known ? count : null); }, [onCount, known, count]);

  const openDog = (dogId: string) => router.push({ pathname: '/dog-health-sharing/[id]', params: { id: dogId } } as never);
  const urgent = known ? findUrgent(current.dogs) : null;
  const urgentBadge = urgent ? expiryBadge(urgent.expiresAt) : null;
  const urgentText = !urgent ? '' : urgent.kind === 'card'
    ? t(urgentBadge?.kind === 'today' ? 'sharing.bannerCardToday' : 'sharing.bannerCardTomorrow', { name: urgent.dogName })
    : t(urgentBadge?.kind === 'today' ? 'sharing.bannerGrantToday' : 'sharing.bannerGrantTomorrow', { person: urgent.personName ?? t('health.shareConnectionFallback'), dog: urgent.dogName });

  return <View style={styles.copy}>
    {urgent ? <View style={[ui.banner, { marginBottom: 6 }]} accessibilityRole="alert" testID="share-expiry-banner">
      <Text style={ui.bannerText}>{urgentText}</Text>
      <TouchableOpacity style={ui.bannerButton} hitSlop={6} accessibilityRole="button" accessibilityLabel={`${t('sharing.extend')}: ${urgentText}`}
        onPress={() => urgent.kind === 'card' ? router.push(`/dog-emergency-card/${urgent.dogId}` as never) : openDog(urgent.dogId)}>
        <Text style={ui.bannerButtonText}>{t('sharing.extend')}</Text>
      </TouchableOpacity>
    </View> : null}
    <SectionLabel>{t('sharing.iShare')}{known ? ` · ${t('sharing.activeCount', { count })}` : ''}</SectionLabel>
    {current.loading ? <ActivityIndicator color={C.accent} />
      : current.error ? <AnyvoCard><Text style={styles.muted}>{t('sharing.iShareLoadFailed')}</Text><AnyvoButton label={t('connect.retry')} onPress={load} /></AnyvoCard>
      : !current.dogs.length && !current.expired.length ? <AnyvoCard><Text style={styles.muted}>{t('sharing.iShareEmpty')}</Text></AnyvoCard>
      : <ListGroup>
        {current.dogs.map((dog, index) => {
          const people = dog.grants.map(grant => `${grant.personName ?? t('health.shareConnectionFallback')} (${t(ROLE_LABELS[grant.role])})${grant.status === 'future' ? ` · ${t('sharing.startsOn', { date: formatDate(new Date(grant.startsAt)) })}` : ''}`);
          const subtitle = [...people, dog.emergencyCard ? t('emergency.open') : null].filter(Boolean).join(' · ');
          const badge = expiryBadge(earliestExpiry([...dog.grants.filter(g => g.status === 'active').map(g => g.expiresAt), dog.emergencyCard?.expiresAt]));
          const pillLabel = badge ? badgeLabel(badge) : null;
          return <ListRow key={dog.dogId} first={index === 0} avatar={<Avatar label={dog.dogName} />} title={dog.dogName} lines={[subtitle]}
            pill={pillLabel ? <Pill label={pillLabel} urgent={isUrgent(badge)} /> : null}
            accessibilityLabel={[dog.dogName, subtitle, pillLabel, t('sharing.openShares')].filter(Boolean).join(', ')} onPress={() => openDog(dog.dogId)} />;
        })}
        {current.expired.length ? <ListRow first={!current.dogs.length} dim avatar={<Avatar tone="muted" icon="hourglass-outline" />} chevron={false}
          title={t('sharing.expiredCount', { count: current.expired.length })}
          lines={showExpired ? [] : [expiredLine(current.expired[0])]}
          accessibilityLabel={t('sharing.expiredCount', { count: current.expired.length })} onPress={() => setShowExpired(v => !v)} testID="share-expired-toggle" /> : null}
        {showExpired ? current.expired.map(item => <ListRow key={item.id} dim avatar={<Avatar tone="muted" label={item.dogName} />} title={item.dogName} lines={[expiredLine(item)]}
          accessibilityLabel={`${item.dogName}, ${expiredLine(item)}`} onPress={() => item.kind === 'card' ? router.push(`/dog-emergency-card/${item.dogId}` as never) : openDog(item.dogId)} />) : null}
      </ListGroup>}
  </View>;

  function expiredLine(item: ExpiredShare): string {
    const what = item.kind === 'card' ? t('sharing.expiredCard', { dog: item.dogName }) : `${item.personName ?? t('health.shareConnectionFallback')} · ${item.dogName}`;
    return `${what} · ${t('sharing.expiredSince', { date: formatDate(new Date(item.expiredAt)) })}`;
  }
}
