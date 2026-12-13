import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Crypto from 'expo-crypto';
import { KeyboardAwareScrollView as ScrollView } from '@/components/ui/KeyboardAwareScrollView';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { DateField } from '@/components/ui/DateField';
import { C } from '@/constants/colors';
import { getLocale, useT } from '@/i18n';
import { showUndoToast } from '@/lib/undoToast';
import { useSession } from '@/lib/session-context';
import { EXAM_TYPES, examTypeByKey } from '@/features/exam-book/catalog';
import {
  defaultChecklist, isoDay, PLAN_LIMITS, PLAN_STATUSES, validatePlan,
  type ChecklistItem, type PlanInput, type PlanIssue,
} from '@/features/exam-plan/model';
import { COUNTRIES, FALLBACK_ORG, orgById, orgsFor, suggestedOrg, type CountryCode } from '@/features/exam-plan/orgs';
import { getPlan, loadPlans, removePlan, restorePlan, savePlan } from '@/features/exam-plan/store';
import { useExamPlanT, type ExamPlanKey } from '@/features/exam-plan/i18n';
import { linkLabel, openPlanUrl } from '@/features/exam-plan/ui/PlannedExamsCard';
import { AddressInput } from '@/features/address-search/AddressInput';

// Prüfung planen oder Planung bearbeiten (Prüfungsplaner, Phase 1). Nur lokal gespeichert.
// Die offizielle Anmeldung bleibt bei der Organisation: hier wird nur deren Seite verlinkt.

const fromIsoDate = (v: string) => new Date(`${v}T12:00:00`);
const inWeeks = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n * 7); return isoDay(d); };

function emptyInput(dogId: string, country: CountryCode | null): PlanInput {
  return {
    dog_id: dogId, exam_date: inWeeks(6), exam_type: 'igp', exam_level: null, location: null, club: null,
    status: 'planned', country, org_id: suggestedOrg(country, 'igp').id, own_url: null, checklist: defaultChecklist(), notes: null,
  };
}

/** Vorgabe ohne gespeichertes Land: Schweizerdeutsch → Schweiz, sonst offen. */
const localeCountry = (): CountryCode | null => (getLocale() === 'gsw' ? 'CH' : null);

export default function ExamPlanEditScreen() {
  const router = useRouter();
  const { t: tApp } = useT();
  const t = useExamPlanT();
  const { user } = useSession();
  const ownerId = user?.id ?? '';
  const params = useLocalSearchParams<{ dogId: string; planId?: string }>();
  const dogId = typeof params.dogId === 'string' ? params.dogId : '';
  const planId = typeof params.planId === 'string' ? params.planId : null;

  const [form, setForm] = useState<PlanInput | null>(null);
  const [urlText, setUrlText] = useState('');
  const [newItem, setNewItem] = useState('');
  const [issues, setIssues] = useState<PlanIssue[]>([]);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const [state, plan] = await Promise.all([
        loadPlans(ownerId).catch(() => ({ plans: [], country: null })),
        planId ? getPlan(ownerId, planId).catch(() => null) : Promise.resolve(null),
      ]);
      if (!alive) return;
      if (plan) {
        setForm({
          dog_id: plan.dog_id, exam_date: plan.exam_date, exam_type: plan.exam_type, exam_level: plan.exam_level,
          location: plan.location, club: plan.club, status: plan.status, country: plan.country, org_id: plan.org_id,
          own_url: plan.own_url, checklist: plan.checklist, notes: plan.notes,
        });
        setUrlText(plan.own_url ?? '');
      } else {
        setForm(emptyInput(dogId, state.country ?? localeCountry()));
      }
    })();
    return () => { alive = false; };
  }, [ownerId, planId, dogId]);

  const orgs = useMemo(() => (form ? orgsFor(form.country, form.exam_type) : []), [form]);
  if (!form) return <SafeAreaView style={s.safe}><ActivityIndicator color={C.trackPrimary} style={{ marginTop: 40 }} /></SafeAreaView>;

  const def = examTypeByKey(form.exam_type) ?? examTypeByKey('other')!;
  const set = <K extends keyof PlanInput>(key: K, value: PlanInput[K]) => setForm(f => (f ? { ...f, [key]: value } : f));
  const chooseType = (key: string) => setForm(f => {
    if (!f || f.exam_type === key) return f;
    const keepOrg = f.org_id && orgsFor(f.country, key).some(o => o.id === f.org_id && (o.examTypes === 'all' || (o.examTypes as readonly string[]).includes(key)));
    return { ...f, exam_type: key, exam_level: null, org_id: keepOrg ? f.org_id : suggestedOrg(f.country, key).id };
  });
  const chooseCountry = (c: CountryCode) => setForm(f => (f ? { ...f, country: c, org_id: suggestedOrg(c, f.exam_type).id } : f));
  const setItems = (fn: (items: ChecklistItem[]) => ChecklistItem[]) => setForm(f => (f ? { ...f, checklist: fn(f.checklist) } : f));
  const addItem = () => {
    const label = newItem.trim().slice(0, PLAN_LIMITS.itemLabel);
    if (!label || form.checklist.length >= PLAN_LIMITS.checklist) return;
    setItems(items => [...items, { id: `c_${Crypto.randomUUID().slice(0, 8)}`, builtin: null, label, done: false }]);
    setNewItem('');
  };

  const save = async () => {
    if (savingRef.current) return;
    const input: PlanInput = { ...form, own_url: urlText.trim() || null };
    const found = validatePlan(input, urlText);
    setIssues(found);
    if (found.length) return;
    savingRef.current = true; setSaving(true);
    try {
      await savePlan(ownerId, input, planId);
      router.back();
    } catch {
      Alert.alert(t('saveFailed'));
    } finally {
      savingRef.current = false; setSaving(false);
    }
  };

  const remove = async () => {
    if (!planId) return;
    const removed = await removePlan(ownerId, planId).catch(() => null);
    if (!removed) { Alert.alert(t('saveFailed')); return; }
    showUndoToast({ message: t('removed'), onUndo: () => { void restorePlan(ownerId, planId); }, onCommit: () => undefined });
    router.back();
  };

  const err = (issue: PlanIssue, key: ExamPlanKey) => issues.includes(issue) ? <Text style={s.error} accessibilityLiveRegion="polite">{t(key)}</Text> : null;
  const selectedOrg = orgById(form.org_id);

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <View style={s.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={tApp('common.back')} onPress={() => router.back()} style={s.iconBtn}>
          <Ionicons name="chevron-back" size={24} color={C.trackText} />
        </TouchableOpacity>
        <Text accessibilityRole="header" style={[s.headerTitle, { flex: 1 }]}>{t(planId ? 'editTitle' : 'newTitle')}</Text>
        <TouchableOpacity accessibilityRole="button" onPress={() => void save()} disabled={saving} style={s.iconBtn}>
          {saving ? <ActivityIndicator color={C.trackPrimary} /> : <Text style={s.saveText}>{t('save')}</Text>}
        </TouchableOpacity>
      </View>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Text style={s.label}>{t('type')}</Text>
        <Chips items={EXAM_TYPES.filter(x => x.key !== 'other').map(x => ({ key: x.key, label: x.label }))} value={form.exam_type} onChange={chooseType} />
        {err('type', 'invalidType')}
        {def.levels.length > 1 ? <>
          <Text style={s.label}>{t('level')}</Text>
          <Chips items={def.levels.map(l => ({ key: l.key, label: l.label }))} value={form.exam_level} onChange={k => set('exam_level', form.exam_level === k ? null : k)} />
        </> : null}

        <DateField label={t('date')} quick="future" value={fromIsoDate(form.exam_date)} onChange={d => set('exam_date', isoDay(d))} />
        {err('date', 'invalidDate')}
        <Field label={t('club')} value={form.club ?? ''} onChange={v => set('club', v)} max={PLAN_LIMITS.text} />
        <Field label={t('location')} value={form.location ?? ''} onChange={v => set('location', v)} max={PLAN_LIMITS.text} address />

        <Text style={s.label}>{t('statusLabel')}</Text>
        <Chips items={PLAN_STATUSES.map(k => ({ key: k, label: t(`status.${k}` as ExamPlanKey) }))} value={form.status} onChange={k => set('status', k as PlanInput['status'])} />

        <Text style={s.label}>{t('country')}</Text>
        <Chips items={COUNTRIES.map(c => ({ key: c, label: t(`country.${c}` as ExamPlanKey) }))} value={form.country} onChange={k => chooseCountry(k as CountryCode)} />

        <Text style={s.label}>{t('org')}</Text>
        <View style={s.card}>
          {orgs.map((o, i) => {
            const on = o.id === form.org_id;
            return (
              <TouchableOpacity
                key={o.id} accessibilityRole="radio" accessibilityState={{ selected: on }}
                onPress={() => set('org_id', o.id)} style={[s.orgRow, i > 0 && s.divider]}
              >
                <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? C.trackPrimary : C.trackTextSec} />
                <Text style={[s.text, { flex: 1 }]}>{o.id === FALLBACK_ORG.id ? t('open.fallback') : o.name}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        {orgs.length === 1 && orgs[0].id === FALLBACK_ORG.id ? <Text style={s.muted}>{t('fallbackNote')}</Text> : null}
        {selectedOrg && !urlText.trim() ? (
          <TouchableOpacity accessibilityRole="link" onPress={() => void openPlanUrl(selectedOrg.url, t)} style={s.outline}>
            <Text style={s.outlineText}>{linkLabel(t, selectedOrg, false)}</Text>
            <Ionicons name="open-outline" size={16} color={C.trackPrimary} />
          </TouchableOpacity>
        ) : null}
        <Field label={t('ownUrl')} value={urlText} onChange={setUrlText} max={500} keyboard="url" />
        <Text style={s.muted}>{t('ownUrlHint')}</Text>
        {err('url', 'invalidUrl')}
        <Text style={s.muted}>{t('disclaimer')}</Text>

        <Text style={s.label}>{t('checklist')}</Text>
        <View style={s.card}>
          {form.checklist.map((item, i) => (
            <View key={item.id} style={[s.orgRow, i > 0 && s.divider]}>
              <TouchableOpacity
                accessibilityRole="checkbox" accessibilityState={{ checked: item.done }} style={s.checkTap}
                onPress={() => setItems(items => items.map(x => x.id === item.id ? { ...x, done: !x.done } : x))}
              >
                <Ionicons name={item.done ? 'checkbox' : 'square-outline'} size={22} color={item.done ? C.trackPrimary : C.trackTextSec} />
                <Text style={[s.text, { flex: 1 }]}>{item.builtin ? t(`check.${item.builtin}` as ExamPlanKey) : item.label}</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('removeItem')} onPress={() => setItems(items => items.filter(x => x.id !== item.id))} style={s.iconBtn}>
                <Ionicons name="close" size={18} color={C.trackTextSec} />
              </TouchableOpacity>
            </View>
          ))}
          <View style={[s.orgRow, form.checklist.length > 0 && s.divider]}>
            <TextInput
              style={[s.text, { flex: 1, minHeight: 44 }]} value={newItem} onChangeText={setNewItem} maxLength={PLAN_LIMITS.itemLabel}
              placeholder={t('itemPlaceholder')} placeholderTextColor={C.trackTextMut} accessibilityLabel={t('itemPlaceholder')}
              onSubmitEditing={addItem} returnKeyType="done"
            />
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('addItem')} onPress={addItem} style={s.iconBtn}>
              <Ionicons name="add-circle-outline" size={22} color={C.trackPrimary} />
            </TouchableOpacity>
          </View>
        </View>

        <Field label={t('notes')} value={form.notes ?? ''} onChange={v => set('notes', v)} max={PLAN_LIMITS.notes} multiline />

        {planId ? <AnyvoButton variant="secondary" icon="trash-outline" label={t('remove')} onPress={() => void remove()} /> : null}
        <AnyvoButton label={t('save')} onPress={() => void save()} loading={saving} />
      </ScrollView>
    </SafeAreaView>
  );
}

function Field({ label, value, onChange, max, multiline, keyboard, address }: {
  label: string; value: string; onChange: (v: string) => void; max: number; multiline?: boolean; keyboard?: 'url'; address?: boolean;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.label}>{label}</Text>
      {address ? (
        <AddressInput style={s.input} value={value} onChangeText={onChange} maxLength={max} accessibilityLabel={label} placeholderTextColor={C.trackTextMut} testID="plan-location" />
      ) : <TextInput
        style={[s.input, multiline && { minHeight: 90, textAlignVertical: 'top' }]} value={value} onChangeText={onChange}
        maxLength={max} multiline={multiline} keyboardType={keyboard} autoCapitalize={keyboard ? 'none' : 'sentences'}
        autoCorrect={!keyboard} accessibilityLabel={label} placeholderTextColor={C.trackTextMut}
      />}
    </View>
  );
}

function Chips({ items, value, onChange }: { items: { key: string; label: string }[]; value: string | null; onChange: (key: string) => void }) {
  return (
    <View style={s.chips}>
      {items.map(it => {
        const on = it.key === value;
        return (
          <TouchableOpacity key={it.key} accessibilityRole="radio" accessibilityState={{ selected: on }} onPress={() => onChange(it.key)} style={[s.chip, on && s.chipOn]}>
            <Text style={[s.chipText, on && s.chipTextOn]}>{it.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  safe:        { flex: 1, backgroundColor: C.trackBg },
  header:      { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 6 },
  headerTitle: { fontSize: 20, fontWeight: '700', color: C.trackText },
  iconBtn:     { padding: 10, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  saveText:    { fontSize: 16, fontWeight: '700', color: C.trackPrimary },
  content:     { padding: 16, gap: 12, paddingBottom: 48 },
  label:       { fontSize: 13, fontWeight: '600', color: C.trackTextSec },
  text:        { fontSize: 15, color: C.trackText },
  muted:       { fontSize: 13, color: C.trackTextSec },
  error:       { fontSize: 13, color: C.trackDanger },
  input:       { backgroundColor: C.trackCard, borderRadius: 14, borderWidth: 1, borderColor: C.trackBorder, paddingHorizontal: 14, paddingVertical: 13, fontSize: 15, color: C.trackText },
  card:        { backgroundColor: C.trackCard, borderRadius: 16, borderWidth: 1, borderColor: C.trackBorder },
  orgRow:      { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 4, minHeight: 52 },
  checkTap:    { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  divider:     { borderTopWidth: 1, borderTopColor: C.trackBorder },
  outline:     { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1.5, borderColor: C.trackPrimary, borderRadius: 12, paddingVertical: 11, paddingHorizontal: 12, minHeight: 44 },
  outlineText: { fontSize: 15, fontWeight: '700', color: C.trackPrimary, textAlign: 'center', flexShrink: 1 },
  chips:       { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip:        { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard, minHeight: 44, justifyContent: 'center' },
  chipOn:      { backgroundColor: C.trackPrimary, borderColor: C.trackPrimary },
  chipText:    { fontSize: 14, color: C.trackText },
  chipTextOn:  { color: '#000000', fontWeight: '700' },
});
