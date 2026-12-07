import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { C } from '@/constants/colors';
import { formatDate, formatTime } from '@/i18n/format';
import { getPlanSignup, type PlanSignupInfo } from '@/services/trainingsService';
import { useTrainingsT } from './i18n';
import { seatsText, statusLine } from './labels';
import type { MyPlan, SignupStatus } from './model';
import { SignupButton } from './SignupButton';
import { ts } from './styles';

/**
 * Anmeldung auf der Seite eines Trainingstags. Ohne Anmeldung (oder älterer Server) unsichtbar.
 * Mitglieder: eigener Status und Knopf. Leitung/Trainer:innen: Liste mit Namen.
 */
export function PlanSignupBar({ planId, groupId, title, startsAtMs, onError }: {
  planId: string; groupId: string; title: string; startsAtMs: number; onError: (m: string) => void;
}) {
  const t = useTrainingsT();
  const [info, setInfo] = useState<PlanSignupInfo | null>(null);

  const load = useCallback(() => {
    let alive = true;
    void getPlanSignup(planId).then(r => { if (alive) setInfo(r); });
    return () => { alive = false; };
  }, [planId]);
  useEffect(load, [load]);

  if (!info || !info.open) return null;

  const plan: MyPlan = {
    kind: 'plan', planId, groupId, groupTitle: '', title, startsAtMs, durationMinutes: null, meetingPoint: null,
    batchId: info.batchId, isLead: info.isLead, response: null, signup: info,
  };
  const status = statusLine(plan, t);
  const closes = info.closesAtMs && info.closesAtMs < startsAtMs
    ? t('closesAt', { date: `${formatDate(new Date(info.closesAtMs), { weekday: 'short', day: '2-digit', month: '2-digit' })} ${formatTime(new Date(info.closesAtMs))}` })
    : null;
  const ratio = info.seats ? Math.min(1, info.inCount / info.seats) : null;

  return (
    <View style={{ marginTop: 12, padding: 14, borderRadius: 16, backgroundColor: C.card, borderWidth: 1, borderColor: C.border }} testID="plan-signup-bar">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={ts.flex}>
          <Text style={ts.rowTitle}>{t('signupTitle')}</Text>
          <Text style={ts.rowSub}>{[info.isLead ? null : status?.text, seatsText(info, t), closes].filter(Boolean).join(' · ')}</Text>
        </View>
        <SignupButton plan={plan} onError={onError} onChange={next => { setInfo({ ...info, ...next.signup }); load(); }} />
      </View>
      {ratio !== null ? (
        <View style={ts.seats}><View style={[ts.seatsFill, { width: `${Math.round(ratio * 100)}%` }, ratio >= 1 && { backgroundColor: C.warning }]} /></View>
      ) : null}
      {info.isLead && info.people ? <PeopleList people={info.people} /> : null}
    </View>
  );
}

function PeopleList({ people }: { people: NonNullable<PlanSignupInfo['people']> }) {
  const t = useTrainingsT();
  if (people.length === 0) return <Text style={[ts.hint, { marginTop: 10 }]}>{t('nobody')}</Text>;
  const parts: { key: SignupStatus; label: string }[] = [
    { key: 'in', label: t('peopleIn') }, { key: 'wait', label: t('peopleWait') }, { key: 'out', label: t('peopleOut') },
  ];
  return (
    <View style={{ marginTop: 10, gap: 6 }}>
      {parts.map(p => {
        const names = people.filter(x => x.status === p.key).map(x => x.name || '—');
        return names.length ? (
          <Text key={p.key} style={ts.hint} testID={`plan-signup-${p.key}`}>
            <Text style={{ color: C.white, fontWeight: '800' }}>{`${p.label} (${names.length}): `}</Text>{names.join(', ')}
          </Text>
        ) : null;
      })}
    </View>
  );
}
