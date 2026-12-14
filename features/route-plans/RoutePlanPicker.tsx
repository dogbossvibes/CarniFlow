import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { formatKm } from '@/features/zughund/ui';
import { estimateMin, routeLengthM, WALK_KMH, type RoutePlan } from './model';
import { listRoutePlans } from './storage';
import { RoutePlanThumb } from './RoutePlanThumb';
import type { RoutePlansT } from './i18n';

const ACCENT = '#00FFCC';

/**
 * Strecken des Kontos; lädt bei jedem Öffnen des Bildschirms neu (z. B. nach «Neue zeichnen»)
 * und wenn sich `refresh` ändert (Speichern/Löschen auf demselben Bildschirm).
 */
export function useRoutePlans(userId: string | null, refresh = 0): { plans: RoutePlan[]; loaded: boolean } {
  const [state, setState] = useState<{ plans: RoutePlan[]; loaded: boolean }>({ plans: [], loaded: false });
  const load = useCallback(() => {
    let alive = true;
    void listRoutePlans(userId).then(plans => { if (alive) setState({ plans, loaded: true }); });
    return () => { alive = false; };
  }, [userId]);
  useFocusEffect(load);
  useEffect(() => (refresh ? load() : undefined), [refresh, load]);
  return state;
}

/** Meta-Zeile einer Strecke: «Runde · 4,34 km · ≈ 24 min». */
export function routeMeta(plan: Pick<RoutePlan, 'points' | 'shape'>, t: RoutePlansT, comma: boolean, paceSecPerKm: number | null): string {
  const m = routeLengthM(plan.points, plan.shape);
  const km = formatKm(m, comma);
  const base = plan.shape === 'outBack'
    ? `${t('shape.outBack')} · ${t('outBackMeta', { half: formatKm(m / 2, comma), km })}`
    : t('rowMeta', { shape: t(plan.shape === 'loop' ? 'shape.loop' : 'shape.line'), km });
  const pace = paceSecPerKm ?? 3600 / WALK_KMH;
  return `${base} · ${t('rowEst', { min: estimateMin(m, pace) })}`;
}

/**
 * Eine Strecke als Zeile. Mit `onEdit` kommt rechts ein Stift dazu: Zeile antippen wählt aus,
 * Stift antippen öffnet die Strecke zum Bearbeiten (gleiche Liste für Gassi und Zughundesport).
 */
export function RoutePlanRow({ plan, active, onPress, onEdit, t, comma, paceSecPerKm, testID, radio = true }: {
  plan: RoutePlan; active: boolean; onPress: () => void; onEdit?: () => void; t: RoutePlansT; comma: boolean; paceSecPerKm: number | null; testID?: string; radio?: boolean;
}) {
  return (
    <TouchableOpacity testID={testID} accessibilityRole={radio ? 'radio' : 'button'} accessibilityState={radio ? { selected: active } : undefined} onPress={onPress}
      // VoiceOver fasst Knöpfe innerhalb dieser Zeile zu einem Element zusammen; der Stift ist
      // dort nicht einzeln erreichbar. Darum gibt es «bearbeiten» zusätzlich als Bedienhilfen-Aktion.
      accessibilityActions={onEdit ? [{ name: 'edit', label: t('editA11y', { name: plan.name }) }] : undefined}
      onAccessibilityAction={onEdit ? e => { if (e.nativeEvent.actionName === 'edit') onEdit(); } : undefined}
      style={[s.row, active && s.rowActive]}>
      <RoutePlanThumb points={plan.points} shape={plan.shape} active={active} />
      <View style={{ flex: 1 }}>
        <Text style={s.name} numberOfLines={1}>{plan.name}</Text>
        <Text style={s.meta} numberOfLines={2}>{routeMeta(plan, t, comma, paceSecPerKm)}</Text>
      </View>
      {onEdit ? (
        <TouchableOpacity testID={testID ? `${testID}-edit` : undefined} accessibilityRole="button" accessibilityLabel={t('editA11y', { name: plan.name })}
          onPress={onEdit} hitSlop={6} style={s.editBtn}>
          <Ionicons name="pencil" size={17} color="#cfdad6" />
        </TouchableOpacity>
      ) : null}
      {radio ? <Ionicons name={active ? 'radio-button-on' : 'radio-button-off'} size={22} color={active ? ACCENT : '#7d8c88'} /> : null}
    </TouchableOpacity>
  );
}

/**
 * Auswahl «Strecke (freiwillig)». Zeigt die drei zuletzt bearbeiteten Strecken (die gewählte
 * immer dabei), «Ohne Strecke» und «Neue zeichnen». Standard ist «Ohne Strecke».
 * Mit `onEdit` hat jede Strecke einen Stift; `linkedHint` sagt, dass die Liste geteilt ist.
 */
export function RoutePlanPicker({ plans, selectedId, onSelect, onNew, onAll, onEdit, linkedHint, t, comma, paceSecPerKm, max = 3, title = true }: {
  plans: readonly RoutePlan[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onNew: () => void;
  onAll: () => void;
  onEdit?: (id: string) => void;
  linkedHint?: string;
  t: RoutePlansT;
  comma: boolean;
  paceSecPerKm: number | null;
  max?: number;
  title?: boolean;
}) {
  const sel = plans.find(p => p.id === selectedId) ?? null;
  const shown = [...(sel ? [sel] : []), ...plans.filter(p => p.id !== selectedId)].slice(0, max);
  return (
    <View style={s.card} testID="route-plan-picker">
      {title && (
        <View style={s.head}>
          <Text style={s.title}>{t('pickTitle')}</Text>
          {plans.length > 0 && (
            <TouchableOpacity accessibilityRole="link" onPress={onAll} hitSlop={10}><Text style={s.link}>{`${t('pickAll')} ›`}</Text></TouchableOpacity>
          )}
        </View>
      )}
      <View style={{ gap: 8, marginTop: title ? 10 : 0 }}>
        {shown.map(p => (
          <RoutePlanRow key={p.id} testID={`route-plan-${p.id}`} plan={p} active={p.id === selectedId} t={t} comma={comma} paceSecPerKm={paceSecPerKm}
            onPress={() => onSelect(p.id === selectedId ? null : p.id)} onEdit={onEdit ? () => onEdit(p.id) : undefined} />
        ))}
        <View style={s.chips}>
          <TouchableOpacity testID="route-plan-none" accessibilityRole="radio" accessibilityState={{ selected: !selectedId }} onPress={() => onSelect(null)}
            style={[s.chip, !selectedId && s.chipOn]}>
            <Text style={[s.chipText, !selectedId && { color: ACCENT }]}>{t('pickNone')}</Text>
          </TouchableOpacity>
          <TouchableOpacity testID="route-plan-new" accessibilityRole="button" onPress={onNew} style={s.chip}>
            <Text style={[s.chipText, { color: ACCENT }]}>{`＋ ${t('pickNew')}`}</Text>
          </TouchableOpacity>
        </View>
        {linkedHint && plans.length > 0 ? (
          <View style={s.linked} testID="route-plan-linked">
            <Ionicons name="link" size={13} color="#9fb3ad" style={{ marginTop: 1 }} />
            <Text style={[s.hint, { flex: 1 }]}>{linkedHint}</Text>
          </View>
        ) : null}
        {sel ? <Text style={s.hint}>{t('pickHint')}</Text> : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: '#111111', borderRadius: 18, borderWidth: 1, borderColor: 'rgba(0,255,204,0.33)', padding: 14, marginTop: 12 },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  title: { color: ACCENT, fontSize: 12, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' },
  link: { color: ACCENT, fontSize: 12.5, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.04)', borderWidth: 1.5, borderColor: 'transparent', minHeight: 60 },
  rowActive: { backgroundColor: 'rgba(0,255,204,0.08)', borderColor: ACCENT },
  name: { color: '#fff', fontSize: 15, fontWeight: '800' },
  meta: { color: '#8fa29d', fontSize: 12, marginTop: 2 },
  chips: { flexDirection: 'row', gap: 8 },
  chip: { flex: 1, minHeight: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'transparent', paddingHorizontal: 10 },
  chipOn: { borderColor: 'rgba(0,255,204,0.5)' },
  chipText: { color: '#cfdad6', fontSize: 13, fontWeight: '700' },
  hint: { color: '#7f928d', fontSize: 11.5, lineHeight: 16 },
  linked: { flexDirection: 'row', gap: 6, alignItems: 'flex-start' },
  editBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)' },
});
