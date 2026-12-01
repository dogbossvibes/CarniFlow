import { useCallback, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import { isoDay } from '@/features/exam-plan/model';
import { contactStyles as cs } from '@/features/contacts/contactStyles';
import type { ClubExam } from '@/features/tracking-exchange/groups/examService';
import { useGroupServices } from '../groupHub';
import { formatExamDate } from './format';
import { kindLabel, sortExams } from './examLogic';
import { useClubExamT } from './i18n';

/** Abschnitt «Prüfungen» in der Gruppe (Prüfungsplaner Teil 2). Server ohne Vereinsprüfung → Abschnitt fehlt still. */
export function GroupExamsCard({ groupId }: { groupId: string }) {
  const t = useClubExamT();
  const router = useRouter();
  const services = useGroupServices();
  const [state, setState] = useState<{ exams: ClubExam[]; canPlan: boolean } | null>(null);

  useFocusEffect(useCallback(() => {
    const exams = services.exams;
    if (!exams || !groupId) return;
    let alive = true;
    exams.list(groupId)
      .then(r => { if (alive) setState({ exams: r.exams, canPlan: r.canPlan }); })
      .catch(() => { if (alive) setState(null); });
    return () => { alive = false; };
  }, [services.exams, groupId]));

  if (!state) return null;
  const list = sortExams(state.exams, isoDay(new Date())).slice(0, 6);
  return (
    <AnyvoCard>
      <Text style={cs.section}>{t('sectionTitle')}</Text>
      {list.length === 0 ? <Text style={cs.body}>{t('none')}</Text> : null}
      {list.map((e, i) => (
        <View key={e.examId}>
          {i > 0 ? <View style={cs.divider} /> : null}
          <TouchableOpacity style={cs.row} accessibilityRole="button" testID={`exam-row-${e.examId}`}
            onPress={() => router.push({ pathname: '/groups/exam/[id]', params: { id: e.examId, groupId } } as never)}>
            <View style={cs.rowText}>
              <Text style={cs.rowTitle}>{e.title}</Text>
              <Text style={cs.rowSub}>{[
                formatExamDate(e.examDate),
                e.examKinds.map(k => kindLabel(k, null, t('other'))).join(' · '),
                e.practice ? t('practiceTag') : null,
                t(`status.${e.status}`),
              ].filter(Boolean).join(' · ')}</Text>
            </View>
            <Text style={cs.textButtonLabel}>{t('open')}</Text>
          </TouchableOpacity>
        </View>
      ))}
      {state.canPlan ? (
        <View style={cs.actions}>
          <AnyvoButton style={cs.flex} label={t('create')} icon="ribbon-outline" variant="secondary"
            onPress={() => router.push({ pathname: '/groups/exam/edit', params: { groupId } } as never)} />
        </View>
      ) : null}
      <Text style={[cs.hint, { marginTop: 8 }]}>{t('sectionHint')}</Text>
    </AnyvoCard>
  );
}
