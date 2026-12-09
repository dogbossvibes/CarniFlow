import { useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { formatDate, formatTime } from '@/i18n/format';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { useToast } from '@/components/ui/Toast';
import { haptic } from '@/lib/haptics';
import { joinBatch } from '@/services/trainingsService';
import { useTrainingsT } from './i18n';
import { statusLine } from './labels';
import { batchPlans, joinableCount, type MyPlan } from './model';
import { SignupButton } from './SignupButton';
import { ts } from './styles';
import { useMyTrainings } from './useMyTrainings';

/**
 * Ein Ausgabe-Paket (Mockup Bild 3): alle Termine einer Ausgabe, mit einem Tipp anmelden,
 * oder «Bei allen freien Terminen anmelden». Ziel der Mitteilung «Neue Trainingstermine».
 */
export function BatchScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const batchId = typeof id === 'string' ? id : '';
  const router = useRouter();
  const t = useTrainingsT();
  const { t: tc } = useT();
  const { showToast, toast } = useToast();
  const { data, loading, error, reload, replacePlan } = useMyTrainings();
  const [busy, setBusy] = useState(false);
  const plans = data ? batchPlans(data.items, batchId) : [];
  const groups = [...new Set(plans.map(p => p.groupTitle))];
  const joinable = joinableCount(plans);
  const lead = plans.length > 0 && plans.every(p => p.isLead);
  const back = () => { if (router.canGoBack()) router.back(); else router.replace('/trainings' as never); };

  const joinAll = async () => {
    setBusy(true);
    const n = await joinBatch(batchId);
    setBusy(false);
    if (n === null) { haptic.error(); showToast(t('signupFailed')); return; }
    haptic.success();
    showToast(n > 0 ? t('joinedAll', { count: n }) : t('nothingToJoin'));
    void reload();
  };

  return (
    <SafeAreaView style={ts.safe} edges={['top', 'bottom']}>
      <View style={ts.header}>
        <TouchableOpacity style={ts.iconBtn} onPress={back} hitSlop={8} accessibilityRole="button" accessibilityLabel={tc('common.back')}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <View style={ts.flex}>
          <Text style={ts.headerTitle} accessibilityRole="header" numberOfLines={1}>{plans[0]?.title || t('batchTitle')}</Text>
          <Text style={ts.headerSub} numberOfLines={1}>{groups.join(' + ') || t('batchTitle')}</Text>
        </View>
        <TouchableOpacity style={ts.iconBtn} onPress={() => router.push('/trainings' as never)} accessibilityRole="button"
          accessibilityLabel={t('title')} testID="batch-all">
          <Ionicons name="calendar-outline" size={20} color={C.white} />
        </TouchableOpacity>
      </View>
      <ScrollView contentContainerStyle={ts.content}>
        {data === null && loading ? <ActivityIndicator color={C.accent} style={{ marginTop: 24 }} /> : null}
        {data === null && !loading && error ? <Text style={ts.empty}>{t('loadFailed')}</Text> : null}
        {data && plans.length === 0 ? <Text style={ts.empty} testID="batch-empty">{t('batchEmpty')}</Text> : null}
        {plans.length > 0 && !lead ? <Text style={[ts.hint, { marginBottom: 10 }]}>{t('batchHint')}</Text> : null}
        {plans.map(p => <BatchCard key={p.planId} plan={p} onChange={replacePlan} onError={showToast}
          onOpen={() => router.push({ pathname: '/groups/plan/[id]', params: { id: p.planId, groupId: p.groupId } } as never)} />)}
        {plans.length > 0 ? <Text style={[ts.hint, { marginTop: 6 }]}>{t('privacyMember')}</Text> : null}
      </ScrollView>
      {joinable > 1 ? (
        <View style={ts.footer}>
          <AnyvoButton label={t('joinAll')} onPress={() => void joinAll()} loading={busy} disabled={busy} />
        </View>
      ) : null}
      {toast}
    </SafeAreaView>
  );
}

function BatchCard({ plan, onChange, onError, onOpen }: { plan: MyPlan; onChange: (p: MyPlan) => void; onError: (m: string) => void; onOpen: () => void }) {
  const t = useTrainingsT();
  const d = new Date(plan.startsAtMs);
  const end = plan.durationMinutes ? new Date(plan.startsAtMs + plan.durationMinutes * 60_000) : null;
  const s = plan.signup;
  const status = statusLine(plan, t);
  const mine = s.myStatus === 'in';
  const ratio = s.seats ? Math.min(1, s.inCount / s.seats) : null;
  return (
    <TouchableOpacity onPress={onOpen} activeOpacity={0.85} accessibilityRole="button" testID={`batch-card-${plan.planId}`}
      style={{ padding: 13, borderRadius: 16, marginBottom: 8, backgroundColor: mine ? `${C.accent}14` : C.card, borderWidth: 1, borderColor: mine ? `${C.accent}66` : C.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={ts.flex}>
          <Text style={ts.rowTitle}>{`${formatDate(d, { weekday: 'short', day: '2-digit', month: '2-digit' })} · ${formatTime(d)}${end ? `–${formatTime(end)}` : ''}`}</Text>
          <Text style={ts.rowSub} numberOfLines={1}>{[plan.groupTitle, status?.text].filter(Boolean).join(' · ')}</Text>
        </View>
        <SignupButton plan={plan} onChange={onChange} onError={onError} />
      </View>
      {ratio !== null ? (
        <View style={ts.seats}><View style={[ts.seatsFill, { width: `${Math.round(ratio * 100)}%` }, ratio >= 1 && { backgroundColor: C.warning }]} /></View>
      ) : null}
    </TouchableOpacity>
  );
}
