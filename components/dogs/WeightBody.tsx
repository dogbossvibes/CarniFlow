import { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Svg, { Circle, Ellipse, Path } from 'react-native-svg';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { AnyvoBottomSheet } from '@/components/ui/AnyvoBottomSheet';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { DateField } from '@/components/ui/DateField';
import { useToast } from '@/components/ui/Toast';
import { fromISODate } from '@/features/dogs/dateInput';
import { BODY_CONDITION_GROUPS, bodyConditionGroup, parseComfortRange, sortedScores, type BodyConditionGroup } from '@/features/dogs/bodyCondition';
import {
  createBodyConditionScore, deleteBodyConditionScore, loadTrainingMinutes, loadWeightBody, saveWeightSettings, updateBodyConditionScore,
  ADULT_SIZE_CLASSES, type AdultSizeClass, type BodyConditionScore, type WeightBodyData,
} from '@/services/weightBodyService';
import { PUPPY_SIZE_RANGES, PUPPY_STUDY_BREED_KG, hasPuppyCurve } from '@/features/dogs/puppyGrowth';
import { suggestedAdultSizeClassForBreedText } from '@/features/dogs/breeds';
import { formatNumber } from '@/i18n/format';

// Gewichtsverlauf Teil 2 (12.12.2026): Körperzustand und Wohlfühlbereich.
// Eigene Blätter (nicht das Sammelformular der Gesundheitsakte), damit bestehende
// Erfassungen unverändert bleiben.

const SHAPES: Record<BodyConditionGroup, { waist: number; belly: number }> = {
  thin: { waist: 8, belly: 10 }, ideal: { waist: 11.5, belly: 12.5 }, heavy: { waist: 16, belly: 16 }, obese: { waist: 20, belly: 19 },
};

/** Eigene, schematische Draufsicht eines Hundes (kein WSAVA-Bild). */
export function BodyConditionDog({ group, active }: { group: BodyConditionGroup; active: boolean }) {
  const { waist, belly } = SHAPES[group];
  const color = active ? C.trackPrimary : '#c9cdd3';
  const cx = 37, chest = 15, hip = 13;
  const body = `M${cx - 6},30 C${cx - chest},31 ${cx - chest - 1},40 ${cx - chest},48 C${cx - chest + 1},56 ${cx - waist},60 ${cx - waist},66 C${cx - waist},72 ${cx - belly},76 ${cx - hip},82 C${cx - hip},92 ${cx - 6},96 ${cx},96 C${cx + 6},96 ${cx + hip},92 ${cx + hip},82 C${cx + belly},76 ${cx + waist},72 ${cx + waist},66 C${cx + waist},60 ${cx + chest - 1},56 ${cx + chest},48 C${cx + chest + 1},40 ${cx + chest},31 ${cx + 6},30 Z`;
  const legs = [-1, 1].flatMap(side => [[chest, 38, -4], [hip, 86, 6]].map(([offset, y, dy]) => `M${cx + side * offset},${y} l${side * 7},${dy}`)).join(' ');
  return <Svg width={63} height={95} viewBox="0 0 74 112" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <Ellipse cx={cx} cy={17} rx={8} ry={10} fill="none" stroke={color} strokeWidth={2} />
    <Path d={`M${cx - 7},11 L${cx - 13},5 L${cx - 9},16 M${cx + 7},11 L${cx + 13},5 L${cx + 9},16 M${cx - 4},27 L${cx - 6},30 M${cx + 4},27 L${cx + 6},30 ${legs}`} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    <Path d={`M${cx},96 Q${cx + 3},104 ${cx + 1},110`} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" />
    <Path d={body} fill="none" stroke={color} strokeWidth={2} />
    {group === 'thin' ? <>
      <Path d={[40, 46, 52].map(y => `M${cx - 11},${y} Q${cx},${y + 3} ${cx + 11},${y}`).join(' ')} fill="none" stroke={color} strokeOpacity={0.7} />
      <Circle cx={cx - 8} cy={84} r={1.8} fill={color} /><Circle cx={cx + 8} cy={84} r={1.8} fill={color} />
    </> : null}
  </Svg>;
}

const dateKey = (value: Date) => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;

export function BodyConditionSheet({ visible, dogId, dogName, editing, onClose, onSaved }: {
  visible: boolean; dogId: string; dogName: string; editing: BodyConditionScore | null; onClose: () => void; onSaved: () => void;
}) {
  return <AnyvoBottomSheet keyboardAware closeButton visible={visible} onClose={onClose}>
    {visible ? <BodyConditionForm key={editing?.id ?? 'new'} dogName={dogName} editing={editing} onClose={onClose} onSaved={onSaved} dogId={dogId} /> : null}
  </AnyvoBottomSheet>;
}

function BodyConditionForm({ dogId, dogName, editing, onClose, onSaved }: { dogId: string; dogName: string; editing: BodyConditionScore | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useT();
  const { showToast } = useToast();
  const [score, setScore] = useState<number | null>(editing?.score ?? null);
  const [date, setDate] = useState<Date | null>(editing ? fromISODate(editing.scored_on) : new Date());
  const [note, setNote] = useState(editing?.note ?? '');
  const [saving, setSaving] = useState(false);
  const selectedGroup = score !== null ? bodyConditionGroup(score) : null;

  const save = async () => {
    if (saving || score === null || !date) return;
    setSaving(true);
    try {
      const input = { scored_on: dateKey(date), score, note: note.trim() || null };
      const result = editing ? await updateBodyConditionScore(editing.id, input) : await createBodyConditionScore(dogId, input);
      if (result.error) throw new Error(result.error.message);
      showToast(t(editing ? 'health.uxUpdated' : 'health.recordSaved'));
      onSaved(); onClose();
    } catch { showToast(t('health.uxSaveFailed')); }
    finally { setSaving(false); }
  };
  const remove = () => {
    if (!editing) return;
    Alert.alert(t('weightJournal.bcs.delete'), t('weightJournal.bcs.deleteConfirm'), [
      { text: t('health.shareCancel'), style: 'cancel' },
      { text: t('backpack.delete'), style: 'destructive', onPress: async () => {
        const result = await deleteBodyConditionScore(editing.id);
        if (result.error) { showToast(t('health.uxDeleteFailed')); return; }
        showToast(t('health.uxEntryDeleted')); onSaved(); onClose();
      } },
    ]);
  };

  return <>
    <ScrollView style={s.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <Text accessibilityRole="header" style={s.title}>{t(editing ? 'weightJournal.bcs.edit' : 'weightJournal.bcs.add')}</Text>
      <Text style={s.muted}>{t('weightJournal.bcs.intro', { name: dogName })}</Text>
      <View style={s.groups} accessibilityRole="radiogroup">
        {BODY_CONDITION_GROUPS.map(group => {
          const active = selectedGroup === group.key;
          const range = `${group.from}–${group.to}`;
          return <TouchableOpacity key={group.key} accessibilityRole="radio" accessibilityState={{ selected: active }}
            accessibilityLabel={`${t(`weightJournal.bcs.group.${group.key}`)}, ${t('weightJournal.bcs.stage', { range })}. ${t(`weightJournal.bcs.desc.${group.key}`)}`}
            onPress={() => setScore(current => current !== null && current >= group.from && current <= group.to ? current : group.pick)} style={[s.group, active && s.groupActive]}>
            <BodyConditionDog group={group.key} active={active} />
            <View style={s.groupCopy}>
              <Text style={s.groupTitle}>{t(`weightJournal.bcs.group.${group.key}`)} <Text style={s.muted}>· {t('weightJournal.bcs.stage', { range })}</Text></Text>
              <Text style={s.muted}>{t(`weightJournal.bcs.desc.${group.key}`)}</Text>
            </View>
          </TouchableOpacity>;
        })}
      </View>
      <Text style={s.label}>{t('weightJournal.bcs.fine')}</Text>
      <View style={s.scale} accessibilityRole="radiogroup">
        {Array.from({ length: 9 }, (_, index) => index + 1).map(value => <TouchableOpacity key={value} accessibilityRole="radio" accessibilityState={{ selected: score === value }} accessibilityLabel={t('weightJournal.bcs.scoreA11y', { score: value })} onPress={() => setScore(value)} style={[s.step, score === value && s.stepActive]}>
          <Text style={[s.stepText, score === value && s.stepTextActive]}>{value}</Text>
        </TouchableOpacity>)}
      </View>
      <Text style={[s.muted, s.source]}>{t('weightJournal.bcs.source')}</Text>
      <DateField style={s.gap} label={t('weightJournal.bcs.date')} value={date} onChange={setDate} maximumDate={new Date()} />
      <Text style={s.label}>{t('training.exerciseNoteLabel')}</Text>
      <TextInput value={note} onChangeText={setNote} accessibilityLabel={t('training.exerciseNoteLabel')} placeholder={t('health.uxOptional')} placeholderTextColor={C.trackTextMut} style={s.input} />
    </ScrollView>
    <View style={s.footer}>
      <AnyvoButton label={t('backpack.save')} icon="checkmark" onPress={save} loading={saving} disabled={score === null || !date} />
      {editing ? <AnyvoButton label={t('weightJournal.bcs.delete')} variant="secondary" onPress={remove} /> : null}
    </View>
  </>;
}

export function ComfortRangeSheet({ visible, dogId, data, onClose, onSaved }: { visible: boolean; dogId: string; data: WeightBodyData; onClose: () => void; onSaved: () => void }) {
  return <AnyvoBottomSheet keyboardAware closeButton visible={visible} onClose={onClose}>
    {visible ? <ComfortRangeForm dogId={dogId} data={data} onClose={onClose} onSaved={onSaved} /> : null}
  </AnyvoBottomSheet>;
}

const formatKg = (value: number | null) => value === null ? '' : String(value);

function ComfortRangeForm({ dogId, data, onClose, onSaved }: { dogId: string; data: WeightBodyData; onClose: () => void; onSaved: () => void }) {
  const { t } = useT();
  const { showToast } = useToast();
  const [min, setMin] = useState(formatKg(data.settings?.comfort_min_kg ?? null));
  const [max, setMax] = useState(formatKg(data.settings?.comfort_max_kg ?? null));
  const [saving, setSaving] = useState(false);
  const persist = async (range: { min: number | null; max: number | null }) => {
    setSaving(true);
    try {
      // Erwartete Endgrösse (Wachstumskurve) bleibt beim Ändern des Bereichs erhalten.
      const result = await saveWeightSettings(dogId, { comfort_min_kg: range.min, comfort_max_kg: range.max, adult_size_class: data.settings?.adult_size_class ?? null });
      if (result.error) throw new Error(result.error.message);
      showToast(t('health.recordSaved')); onSaved(); onClose();
    } catch { showToast(t('health.uxSaveFailed')); }
    finally { setSaving(false); }
  };
  const save = () => {
    const range = parseComfortRange(min, max);
    if (range === 'invalid') { showToast(t('weightJournal.comfort.invalid')); return; }
    void persist(range);
  };
  const hasRange = data.settings?.comfort_min_kg != null || data.settings?.comfort_max_kg != null;
  return <>
    <Text accessibilityRole="header" style={s.title}>{t('weightJournal.comfort.title')}</Text>
    <Text style={s.muted}>{t('weightJournal.comfort.help')}</Text>
    <View style={s.row}>
      <View style={s.flex}><Text style={s.label}>{t('weightJournal.comfort.from')}</Text><TextInput value={min} onChangeText={setMin} keyboardType="decimal-pad" accessibilityLabel={t('weightJournal.comfort.from')} placeholder="—" placeholderTextColor={C.trackTextMut} style={s.input} /></View>
      <View style={s.flex}><Text style={s.label}>{t('weightJournal.comfort.to')}</Text><TextInput value={max} onChangeText={setMax} keyboardType="decimal-pad" accessibilityLabel={t('weightJournal.comfort.to')} placeholder="—" placeholderTextColor={C.trackTextMut} style={s.input} /></View>
    </View>
    <View style={s.footer}>
      <AnyvoButton label={t('backpack.save')} icon="checkmark" onPress={save} loading={saving} />
      {hasRange ? <AnyvoButton label={t('weightJournal.comfort.remove')} variant="secondary" onPress={() => void persist({ min: null, max: null })} /> : null}
    </View>
  </>;
}

export function PuppySizeSheet({ visible, dogId, dogName, breed = null, sex = null, data, onClose, onSaved }: { visible: boolean; dogId: string; dogName: string; breed?: string | null; sex?: 'male' | 'female' | null; data: WeightBodyData; onClose: () => void; onSaved: () => void }) {
  return <AnyvoBottomSheet closeButton visible={visible} onClose={onClose}>
    {visible ? <PuppySizeForm dogId={dogId} dogName={dogName} breed={breed} sex={sex} data={data} onClose={onClose} onSaved={onSaved} /> : null}
  </AnyvoBottomSheet>;
}

function PuppySizeForm({ dogId, dogName, breed, sex, data, onClose, onSaved }: { dogId: string; dogName: string; breed: string | null; sex: 'male' | 'female' | null; data: WeightBodyData; onClose: () => void; onSaved: () => void }) {
  const { t, locale } = useT();
  const { showToast } = useToast();
  // Vorschlag aus dem Rassestandard (#588): nur vorauswählen, gespeichert wird erst mit «Speichern».
  const suggested = suggestedAdultSizeClassForBreedText(breed, sex);
  const saved = data.settings?.adult_size_class ?? null;
  const [size, setSize] = useState<AdultSizeClass | null>(saved ?? suggested);
  const [saving, setSaving] = useState(false);
  const kg = (value: number) => formatNumber(value, { maximumFractionDigits: 1 }, locale);
  const label = (value: AdultSizeClass) => {
    const range = PUPPY_SIZE_RANGES[value];
    return range.min === null ? t('weightJournal.growth.sizeUnder', { max: kg(range.max!) }) : range.max === null ? t('weightJournal.growth.sizeOver', { min: kg(range.min) }) : t('weightJournal.growth.sizeBetween', { min: kg(range.min), max: kg(range.max) });
  };
  const persist = async (next: AdultSizeClass | null) => {
    setSaving(true);
    try {
      // Wohlfühlbereich bleibt beim Ändern der Endgrösse erhalten.
      const result = await saveWeightSettings(dogId, { comfort_min_kg: data.settings?.comfort_min_kg ?? null, comfort_max_kg: data.settings?.comfort_max_kg ?? null, adult_size_class: next });
      if (result.error) throw new Error(result.error.message);
      showToast(t('health.recordSaved')); onSaved(); onClose();
    } catch { showToast(t('health.uxSaveFailed')); }
    finally { setSaving(false); }
  };
  return <>
    <Text accessibilityRole="header" style={s.title}>{t('weightJournal.growth.title')}</Text>
    <Text style={s.muted}>{t('weightJournal.growth.help', { name: dogName })}</Text>
    {suggested && !saved && breed ? <Text style={[s.muted, s.suggestion]}>{t('weightJournal.growth.suggested', { breed })}</Text> : null}
    <View style={s.groups} accessibilityRole="radiogroup">
      {ADULT_SIZE_CLASSES.map(value => <TouchableOpacity key={value} accessibilityRole="radio" accessibilityState={{ selected: size === value }} onPress={() => setSize(value)} style={[s.sizeRow, size === value && s.groupActive]}>
        <Text style={s.groupTitle}>{label(value)}</Text>
        {hasPuppyCurve(value) ? <Text style={s.muted}>{t('weightJournal.growth.studyBreeds', { min: kg(PUPPY_STUDY_BREED_KG[value].min), max: kg(PUPPY_STUDY_BREED_KG[value].max) })}</Text> : null}
        {value === suggested ? <Text style={[s.muted, s.suggestedRow]}>{t('weightJournal.growth.suggestedRow')}</Text> : null}
        {value === 'xxl' ? <Text style={s.muted}>{t('weightJournal.growth.noCurveShort')}</Text> : null}
      </TouchableOpacity>)}
    </View>
    <Text style={[s.muted, s.source]}>{t('weightJournal.growth.sheetSource')}</Text>
    <View style={s.footer}>
      <AnyvoButton label={t('backpack.save')} icon="checkmark" onPress={() => void persist(size)} loading={saving} disabled={!size} />
      {data.settings?.adult_size_class ? <AnyvoButton label={t('weightJournal.growth.remove')} variant="secondary" onPress={() => void persist(null)} /> : null}
    </View>
  </>;
}

/** Lädt Wohlfühlbereich, Körperzustand und (nur Besitzer:in) Trainingsminuten. Fehler blenden nur die neuen Bereiche aus. */
export function useWeightBody(dogId: string, isOwner: boolean) {
  const [data, setData] = useState<WeightBodyData>({ available: false, settings: null, scores: [] });
  const [training, setTraining] = useState<{ date: string; minutes: number }[]>([]);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion(value => value + 1), []);
  useEffect(() => {
    let active = true;
    if (!dogId) return;
    loadWeightBody(dogId).then(next => { if (active) setData({ ...next, scores: sortedScores(next.scores) }); }).catch(() => { if (active) setData(current => ({ ...current, available: false })); });
    if (isOwner) {
      const from = new Date(); from.setFullYear(from.getFullYear() - 3);
      loadTrainingMinutes(dogId, dateKey(from)).then(rows => { if (active) setTraining(rows); }).catch(() => {});
    }
    return () => { active = false; };
  }, [dogId, isOwner, version]);
  return { data, training: isOwner ? training : [], reload };
}

const s = StyleSheet.create({
  scroll: { flexShrink: 1 },
  title: { color: C.trackText, fontSize: 20, fontWeight: '900', marginBottom: 6 },
  muted: { color: C.trackTextSec, fontSize: 13, lineHeight: 19 },
  groups: { gap: 8, marginTop: 12 },
  group: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 16, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard, minHeight: 64 },
  groupActive: { borderColor: C.trackPrimary, backgroundColor: 'rgba(0,255,204,0.06)' },
  groupCopy: { flex: 1, gap: 2 },
  suggestion: { marginTop: 8, color: C.trackPrimary },
  suggestedRow: { color: C.trackPrimary },
  sizeRow: { paddingHorizontal: 14, paddingVertical: 12, borderRadius: 14, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard, minHeight: 48, justifyContent: 'center', gap: 2 },
  groupTitle: { color: C.trackText, fontSize: 15, fontWeight: '800' },
  label: { color: C.trackTextMut, fontSize: 10, fontWeight: '900', letterSpacing: 1, textTransform: 'uppercase', marginBottom: 6, marginTop: 14 },
  scale: { flexDirection: 'row', gap: 5 },
  step: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard },
  stepActive: { backgroundColor: C.trackPrimary, borderColor: C.trackPrimary },
  stepText: { color: C.trackText, fontSize: 15, fontWeight: '700' },
  stepTextActive: { color: C.accentText },
  source: { marginTop: 8, fontSize: 12 },
  gap: { marginTop: 10 },
  input: { color: C.trackText, backgroundColor: C.trackCard, borderRadius: 14, borderWidth: 1, borderColor: C.trackBorder, paddingHorizontal: 14, paddingVertical: 13, fontSize: 15 },
  footer: { paddingTop: 14, paddingBottom: 6, gap: 8 },
  row: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
});
