import { Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import type { HeatLevel } from './model';

// Kleine Bedienelemente der Zughund-Bildschirme. Ziele mind. 44 pt.

export const ZUGHUND_ACCENT = C.sparteKarteZughund;
const ACCENT = ZUGHUND_ACCENT;

// ── Formatierung (rein) ───────────────────────────────────────────────────────
export function formatClock(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '–';
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

export function formatPace(secPerKm: number | null | undefined): string {
  if (secPerKm == null || !Number.isFinite(secPerKm) || secPerKm <= 0 || secPerKm > 3600) return '–';
  return formatClock(secPerKm);
}

/** km mit zwei (unter 10 km) bzw. einer Nachkommastelle, Dezimalzeichen je Sprache. */
export function formatKm(meters: number, decimalComma = true): string {
  const km = Math.max(0, meters) / 1000;
  const s = km.toFixed(km < 10 ? 2 : 1);
  return decimalComma ? s.replace('.', ',') : s;
}

export function formatOneDecimal(v: number | null | undefined, decimalComma = true): string {
  if (v == null || !Number.isFinite(v)) return '–';
  const s = v.toFixed(1);
  return decimalComma ? s.replace('.', ',') : s;
}

// ── Bausteine ────────────────────────────────────────────────────────────────
export function Chip({ label, active, onPress, testID }: { label: string; active: boolean; onPress: () => void; testID?: string }) {
  return (
    <TouchableOpacity testID={testID} accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress} style={[s.chip, active && s.chipActive]}>
      <Text style={[s.chipText, active && s.chipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

export type SegTone = 'ok' | 'warn' | 'neutral';
export function Segmented<T extends string>({ options, value, onChange, label, tone }: {
  options: readonly { value: T; label: string }[]; value: T | null; onChange: (v: T | null) => void; label: string;
  tone?: (v: T) => SegTone;
}) {
  return (
    <View style={s.segWrap} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text style={s.segLabel}>{label}</Text>
      <View style={s.segRow}>
        {options.map(o => {
          const on = value === o.value;
          const tn = on ? tone?.(o.value) ?? 'ok' : null;
          return (
            <TouchableOpacity key={o.value} accessibilityRole="radio" accessibilityState={{ selected: on }}
              onPress={() => onChange(on ? null : o.value)}
              style={[s.seg, tn === 'ok' && s.segOk, tn === 'warn' && s.segWarn, tn === 'neutral' && s.segNeutral]}>
              <Text style={[s.segText, on && s.segTextOn]} numberOfLines={1}>{o.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const HEAT_COLOR: Record<HeatLevel, string> = { good: C.accent, caution: C.warning, hot: C.danger };

export function HeatBanner({ level, title, detail, hint }: { level: HeatLevel | null; title: string; detail?: string | null; hint?: string | null }) {
  const color = level ? HEAT_COLOR[level] : C.muted;
  return (
    <View style={[s.heat, { borderColor: `${color}66`, backgroundColor: `${color}14` }]} testID="zughund-heat" accessible accessibilityLabel={[title, detail].filter(Boolean).join(', ')}>
      <View style={[s.heatDot, { backgroundColor: color }]} />
      <View style={{ flex: 1 }}>
        <Text style={s.heatTitle}>{title}</Text>
        {detail ? <Text style={s.heatDetail}>{detail}</Text> : null}
        {level ? (
          <View style={s.scale}>
            {(['good', 'caution', 'hot'] as const).map(l => (
              <View key={l} style={[s.scaleBar, { backgroundColor: l === level ? HEAT_COLOR[l] : `${HEAT_COLOR[l]}33` }]} />
            ))}
          </View>
        ) : null}
        {hint ? <Text style={s.heatHint}>{hint}</Text> : null}
      </View>
    </View>
  );
}

export function Metric({ label, value, big }: { label: string; value: string; big?: boolean }) {
  return (
    <View style={s.metric}>
      <Text style={[s.metricValue, big && s.metricBig]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      <Text style={s.metricLabel}>{label}</Text>
    </View>
  );
}

/**
 * Prominente In-App-Offenlegung (Google-Play-Pflicht) für den Hintergrundstandort,
 * mit Text für den Zughund-Lauf. Erscheint VOR der Anfrage der Hintergrund-Freigabe.
 * Schliesst nur über die beiden Knöpfe (Zurück-Taste und Tippen daneben wirken nicht).
 */
export function ZughundLocationDisclosure({ visible, title, body, notNow, cont, onCancel, onContinue }: {
  visible: boolean; title: string; body: string; notNow: string; cont: string; onCancel: () => void; onContinue: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => { /* Zurück bewusst ignorieren */ }}>
      <View style={s.backdrop}>
        <View style={s.card} accessibilityViewIsModal>
          <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ padding: 22 }}>
            <View style={s.iconWrap} importantForAccessibility="no" accessibilityElementsHidden>
              <Ionicons name="location" size={24} color={ACCENT} />
            </View>
            <Text style={s.discTitle} accessibilityRole="header">{title}</Text>
            <Text style={s.discBody}>{body}</Text>
          </ScrollView>
          <View style={s.actions}>
            <Pressable style={[s.btn, s.btnGhost]} onPress={onCancel} accessibilityRole="button" accessibilityLabel={notNow} hitSlop={6}>
              <Text style={s.btnGhostText}>{notNow}</Text>
            </Pressable>
            <Pressable style={[s.btn, s.btnPrimary]} onPress={onContinue} accessibilityRole="button" accessibilityLabel={cont} hitSlop={6}>
              <Text style={s.btnPrimaryText}>{cont}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  chip: { paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: C.border, backgroundColor: C.card },
  chipActive: { borderColor: ACCENT, backgroundColor: `${ACCENT}26` },
  chipText: { color: C.white, fontSize: 14 },
  chipTextActive: { color: C.white, fontWeight: '700' },
  segWrap: { marginTop: 14 },
  segLabel: { color: C.white, fontSize: 14, fontWeight: '700', marginBottom: 8 },
  segRow: { flexDirection: 'row', gap: 8 },
  seg: { flex: 1, minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: C.cardAlt, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  segOk: { borderColor: C.accent, backgroundColor: C.accentDim },
  segWarn: { borderColor: C.warning, backgroundColor: C.warningDim },
  segNeutral: { borderColor: ACCENT, backgroundColor: `${ACCENT}26` },
  segText: { color: '#cfd8d4', fontSize: 13 },
  segTextOn: { color: C.white, fontWeight: '700' },
  heat: { flexDirection: 'row', gap: 12, borderRadius: 16, borderWidth: 1, padding: 14 },
  heatDot: { width: 14, height: 14, borderRadius: 7, marginTop: 4 },
  heatTitle: { color: C.white, fontSize: 15, fontWeight: '800' },
  heatDetail: { color: '#b9c8c4', fontSize: 13, marginTop: 2 },
  heatHint: { color: C.textMuted, fontSize: 12, marginTop: 8, lineHeight: 17 },
  scale: { flexDirection: 'row', gap: 4, marginTop: 8 },
  scaleBar: { flex: 1, height: 5, borderRadius: 3 },
  metric: { flex: 1, alignItems: 'center', backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.border, paddingVertical: 10, paddingHorizontal: 4 },
  metricValue: { color: C.white, fontSize: 20, fontWeight: '800' },
  metricBig: { fontSize: 28 },
  metricLabel: { color: C.textMuted, fontSize: 11, marginTop: 2, textAlign: 'center' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', padding: 22 },
  card: { backgroundColor: C.card, borderRadius: 22, borderWidth: 1, borderColor: C.borderLight, maxHeight: '85%', overflow: 'hidden' },
  iconWrap: { width: 48, height: 48, borderRadius: 14, backgroundColor: `${ACCENT}22`, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  discTitle: { color: C.white, fontSize: 19, fontWeight: '800', marginBottom: 10 },
  discBody: { color: '#cfd8d4', fontSize: 15, lineHeight: 22 },
  actions: { flexDirection: 'row', gap: 10, padding: 16, paddingTop: 4 },
  btn: { flex: 1, minHeight: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  btnGhost: { borderWidth: 1, borderColor: C.borderLight },
  btnGhostText: { color: C.white, fontSize: 15, fontWeight: '700' },
  btnPrimary: { backgroundColor: C.accent },
  btnPrimaryText: { color: C.accentText, fontSize: 15, fontWeight: '800' },
});
