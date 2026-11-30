import { Linking, StyleSheet, Text, TouchableOpacity, View, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { formatDate } from '@/i18n/format';
import { examDisplayName } from '@/features/exam-book/catalog';
import { checklistProgress, daysUntil, isoDay, openPlansForDog, planLink, planPhase, type ExamPlan } from '../model';
import { orgById, type ExamOrg } from '../orgs';
import { toggleChecklistItem } from '../store';
import { useExamPlanT, type ExamPlanKey } from '../i18n';
import { usePlans } from '../usePlans';

// Bereich «Geplant» oben im Prüfungsbuch: Countdown, Stand, Checkliste und Link zur
// offiziellen Anmeldung. Nach dem Termin: «Ergebnis eintragen».

type T = ReturnType<typeof useExamPlanT>;

export function linkLabel(t: T, org: ExamOrg | null, own: boolean): string {
  if (own || !org) return t('open.own');
  if (org.country === '*') return t('open.fallback');
  return t(`open.${org.kind}` as ExamPlanKey, { name: org.name });
}

export async function openPlanUrl(url: string, t: T) {
  try { await Linking.openURL(url); } catch { Alert.alert(t('openFailed')); }
}

export function countdownLabel(t: T, plan: ExamPlan, today: string): string {
  const d = daysUntil(plan.exam_date, today);
  return d === 0 ? t('today') : d === 1 ? t('tomorrow') : t('inDays', { days: d });
}

const dateLabel = (iso: string) => {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : formatDate(d);
};

export function PlannedExamsCard({ ownerId, dogId, onPlan, onEdit, onRecord, today = isoDay(new Date()) }: {
  ownerId: string; dogId: string; onPlan: () => void; onEdit: (planId: string) => void; onRecord: (plan: ExamPlan) => void; today?: string;
}) {
  const t = useExamPlanT();
  const { plans, setState } = usePlans(ownerId);
  const open = openPlansForDog(plans, dogId, today);

  const toggle = async (plan: ExamPlan, itemId: string) => {
    const updated = await toggleChecklistItem(ownerId, plan.id, itemId).catch(() => null);
    if (updated) setState(cur => ({ ...cur, plans: cur.plans.map(p => p.id === updated.id ? updated : p) }));
  };

  return (
    <View style={s.wrap}>
      {open.length > 0 ? <Text style={s.section} accessibilityRole="header">{t('section')}</Text> : null}
      {open.map(plan => {
        const phase = planPhase(plan, today);
        const exam = examDisplayName(plan.exam_type, plan.exam_level);
        const link = planLink(plan);
        const org = link?.orgId ? orgById(link.orgId) : null;
        const progress = checklistProgress(plan.checklist);
        const where = [plan.club, plan.location].filter(Boolean).join(' · ');
        const countdown = phase === 'awaitingResult' ? t('recordResult') : countdownLabel(t, plan, today);
        return (
          <View key={plan.id} style={[s.card, phase === 'awaitingResult' && s.cardDue]}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t('a11yPlan', { exam, date: dateLabel(plan.exam_date), status: t(`status.${plan.status}` as ExamPlanKey), countdown })}
              onPress={() => onEdit(plan.id)} style={s.head}
            >
              <View style={{ flex: 1 }}>
                <Text style={s.title}>{where ? `${exam} · ${where}` : exam}</Text>
                <Text style={s.muted}>{`${dateLabel(plan.exam_date)} · ${t(`status.${plan.status}` as ExamPlanKey)}`}</Text>
              </View>
              {phase !== 'awaitingResult' ? <View style={s.pill}><Text style={s.pillText}>{countdown}</Text></View> : null}
              <Ionicons name="chevron-forward" size={18} color={C.trackTextMut} />
            </TouchableOpacity>

            {phase === 'awaitingResult' ? <>
              <Text style={s.text}>{t('pastHint', { date: dateLabel(plan.exam_date) })}</Text>
              <TouchableOpacity accessibilityRole="button" onPress={() => onRecord(plan)} style={s.primary}>
                <Text style={s.primaryText}>{t('recordResult')}</Text>
              </TouchableOpacity>
            </> : <>
              {plan.checklist.length > 0 ? (
                <View style={s.checks}>
                  <Text style={s.muted}>{`${t('checklist')} · ${t('checkCount', progress)}`}</Text>
                  {plan.checklist.map(item => (
                    <TouchableOpacity
                      key={item.id} accessibilityRole="checkbox" accessibilityState={{ checked: item.done }}
                      onPress={() => void toggle(plan, item.id)} style={s.checkRow}
                    >
                      <Ionicons name={item.done ? 'checkbox' : 'square-outline'} size={22} color={item.done ? C.trackPrimary : C.trackTextSec} />
                      <Text style={[s.text, item.done && s.doneText]}>{item.builtin ? t(`check.${item.builtin}` as ExamPlanKey) : item.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
              {link ? (
                <TouchableOpacity accessibilityRole="link" onPress={() => void openPlanUrl(link.url, t)} style={s.outline}>
                  <Text style={s.outlineText}>{linkLabel(t, org, !link.orgId)}</Text>
                  <Ionicons name="open-outline" size={16} color={C.trackPrimary} />
                </TouchableOpacity>
              ) : null}
            </>}
          </View>
        );
      })}
      <TouchableOpacity accessibilityRole="button" onPress={onPlan} style={s.add}>
        <Ionicons name="calendar-outline" size={18} color={C.trackPrimary} />
        <Text style={s.outlineText}>{t('add')}</Text>
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  wrap:        { gap: 10 },
  section:     { fontSize: 13, fontWeight: '700', color: C.trackTextSec, textTransform: 'uppercase', letterSpacing: 0.5 },
  card:        { backgroundColor: C.trackCard, borderRadius: 16, borderWidth: 1, borderColor: C.trackBorder, padding: 14, gap: 10 },
  cardDue:     { borderColor: C.trackWarning },
  head:        { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  title:       { fontSize: 16, fontWeight: '700', color: C.trackText },
  text:        { fontSize: 15, color: C.trackText, flexShrink: 1 },
  doneText:    { color: C.trackTextSec },
  muted:       { fontSize: 13, color: C.trackTextSec },
  pill:        { backgroundColor: 'rgba(0,255,204,0.14)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  pillText:    { fontSize: 12, fontWeight: '700', color: C.trackPrimary },
  checks:      { gap: 2 },
  checkRow:    { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  outline:     { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1.5, borderColor: C.trackPrimary, borderRadius: 12, paddingVertical: 11, paddingHorizontal: 12, minHeight: 44 },
  outlineText: { fontSize: 15, fontWeight: '700', color: C.trackPrimary, textAlign: 'center', flexShrink: 1 },
  primary:     { backgroundColor: C.trackPrimary, borderRadius: 12, paddingVertical: 12, alignItems: 'center', minHeight: 44, justifyContent: 'center' },
  primaryText: { fontSize: 15, fontWeight: '700', color: '#000000' },
  add:         { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: C.trackBorder, borderStyle: 'dashed', borderRadius: 14, paddingVertical: 12, minHeight: 48 },
});
