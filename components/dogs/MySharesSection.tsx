import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useT, type TranslationKey } from '@/i18n';
import { formatDate } from '@/i18n/format';
import { C } from '@/constants/colors';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { useSession } from '@/lib/session-context';
import { loadMyShares, type MyShareDog, type MyShareGrant } from '@/services/myShares';
import type { HealthRolePreset } from '@/types/health';
import { styles } from './SharedDogsInbox';

const ROLE_LABELS: Record<HealthRolePreset, TranslationKey> = {
  vet: 'health.recordVet', trainer: 'doghub.tab.trainer', family: 'health.uxFamily', caregiver: 'health.uxCaregiver', guest: 'health.uxGuest', custom: 'health.uxCustom',
};

function GrantLine({ grant }: { grant: MyShareGrant }) {
  const { t } = useT();
  const when = grant.status === 'future'
    ? `${t('health.shareFuture')} ${formatDate(new Date(grant.startsAt))}`
    : grant.expiresAt ? t('sharing.until', { date: formatDate(new Date(grant.expiresAt)) }) : t('sharing.unlimited');
  return <View style={[styles.row, { minHeight: 28, gap: 8 }]}>
    <Text style={[styles.muted, styles.flex]} numberOfLines={1}>{grant.personName ?? t('health.shareConnectionFallback')} · {t(ROLE_LABELS[grant.role])}</Text>
    <Text style={[styles.muted, { color: grant.expiresAt || grant.status === 'future' ? C.warning : C.white, fontWeight: '700' }]}>{when}</Text>
  </View>;
}

/** «Ich teile»: eigene Hunde mit laufenden oder geplanten Freigaben. */
export function MySharesSection({ refreshKey = 0 }: { refreshKey?: number }) {
  const { t } = useT();
  const router = useRouter();
  const { user } = useSession();
  const [state, setState] = useState<{ account: string; dogs: MyShareDog[]; error: boolean; loading: boolean }>({ account: '', dogs: [], error: false, loading: true });
  const run = useRef(0);
  const account = user?.id ?? '';
  const load = useCallback(() => {
    if (!account) return;
    const id = ++run.current;
    loadMyShares()
      .then(dogs => { if (id === run.current) setState({ account, dogs, error: false, loading: false }); })
      .catch(() => { if (id === run.current) setState({ account, dogs: [], error: true, loading: false }); });
  }, [account]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => { if (refreshKey) load(); }, [refreshKey, load]);
  useEffect(() => () => { run.current += 1; }, []);
  const current = state.account === account ? state : { account, dogs: [], error: false, loading: true };
  const count = current.dogs.reduce((sum, dog) => sum + dog.grants.filter(g => g.status === 'active').length + (dog.emergencyCard ? 1 : 0), 0);
  return <View style={styles.copy}>
    <Text style={styles.sectionLabel}>{t('sharing.iShare')}{current.loading || current.error ? '' : ` · ${t('sharing.activeCount', { count })}`}</Text>
    {current.loading ? <ActivityIndicator color={C.accent} />
      : current.error ? <AnyvoCard><Text style={styles.muted}>{t('sharing.iShareLoadFailed')}</Text><AnyvoButton label={t('connect.retry')} onPress={load} /></AnyvoCard>
      : !current.dogs.length ? <AnyvoCard><Text style={styles.muted}>{t('sharing.iShareEmpty')}</Text></AnyvoCard>
      : current.dogs.map(dog => <TouchableOpacity key={dog.dogId} style={styles.card} accessibilityRole="button" accessibilityLabel={`${dog.dogName}, ${t('sharing.openShares')}`}
          onPress={() => router.push({ pathname: '/dog-health-sharing/[id]', params: { id: dog.dogId } } as never)}>
          <View style={styles.row}><Ionicons name="paw" size={22} color={C.accent} />
            <View style={styles.flex}><Text style={[styles.text, { fontWeight: '800' }]}>{dog.dogName}</Text>
              <Text style={styles.muted}>{dog.grants.length ? t(dog.grants.length === 1 ? 'sharing.personOne' : 'sharing.personMany', { count: dog.grants.length }) : t('emergency.open')}</Text></View>
            <Ionicons name="chevron-forward" size={20} color={C.muted} /></View>
          {dog.grants.map(grant => <GrantLine key={grant.id} grant={grant} />)}
          {dog.emergencyCard ? <View style={[styles.row, { minHeight: 28, gap: 8 }]}><Text style={[styles.muted, styles.flex]}>{t('emergency.listLine')}</Text>
            <Text style={[styles.muted, { color: dog.emergencyCard.expiresAt ? C.warning : C.white, fontWeight: '700' }]}>{dog.emergencyCard.expiresAt ? t('sharing.until', { date: formatDate(new Date(dog.emergencyCard.expiresAt)) }) : t('sharing.unlimited')}</Text></View> : null}
        </TouchableOpacity>)}
  </View>;
}
