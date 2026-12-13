import { HelpButton } from '@/components/help/HelpButton';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { tapHaptic } from '@/lib/haptics';

// Gemeinsame Bausteine der Obedience- und Mondioring-Ansichten.

export const HERO_COLOR = { obedience: '#2a2136', mondioring: '#272b1b' } as const;

export function Header({ title, onBack, backLabel, help = false }: { title: string; onBack: () => void; backLabel: string; help?: boolean }) {
  return (
    <View style={ringStyles.header}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={backLabel} onPress={onBack} style={ringStyles.iconBtn}>
        <Ionicons name="chevron-back" size={22} color={C.white} />
      </TouchableOpacity>
      <Text style={ringStyles.headerTitle} numberOfLines={1}>{title}</Text>
      <View style={ringStyles.iconBtn}>{help && <HelpButton topicId="ring_sport" autoShow tint={C.white} />}</View>
    </View>
  );
}

export function Chip({ label, on, onPress, testID, role = 'radio' }: { label: string; on: boolean; onPress: () => void; testID?: string; role?: 'radio' | 'checkbox' }) {
  return (
    <TouchableOpacity accessibilityRole={role} accessibilityState={{ checked: on }} testID={testID}
      style={[ringStyles.chip, on && ringStyles.chipOn]} onPress={() => { tapHaptic(); onPress(); }}>
      <Text style={[ringStyles.chipTxt, on && ringStyles.chipTxtOn]}>{label}</Text>
    </TouchableOpacity>
  );
}

export function StatRow({ label, value, accent, warn }: { label: string; value: string; accent?: boolean; warn?: boolean }) {
  return (
    <View style={ringStyles.statRow}>
      <Text style={ringStyles.statLabel}>{label}</Text>
      <Text style={[ringStyles.statValue, accent && { color: C.accent }, warn && { color: C.warning }]}>{value}</Text>
    </View>
  );
}

/** Fortschrittsbalken mit Marken (z. B. Gut / Sehr gut / Vorzüglich). */
export function ScoreBar({ value, max, marks }: { value: number; max: number; marks?: string[] }) {
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <View>
      <View style={ringStyles.bar}><View style={[ringStyles.barFill, { width: `${pct * 100}%` }]} /></View>
      {marks && marks.length > 0 && (
        <View style={ringStyles.marks}>{marks.map(m => <Text key={m} style={ringStyles.mark}>{m}</Text>)}</View>
      )}
    </View>
  );
}

export const ringStyles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 4 },
  headerTitle: { flex: 1, textAlign: 'center', color: C.white, fontSize: 18, fontWeight: '800' },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 20, paddingBottom: 40 },
  card: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 14, marginBottom: 12 },
  eyebrow: { color: C.accent, fontSize: 12, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase' },
  h1: { color: C.white, fontSize: 22, fontWeight: '800', marginTop: 4, marginBottom: 14 },
  body: { color: C.white, fontSize: 15, lineHeight: 21 },
  muted: { color: C.textMuted, fontSize: 13, lineHeight: 18 },
  small: { color: C.textMuted, fontSize: 13, marginTop: 4, marginBottom: 8, marginLeft: 4 },
  hint: { color: C.textMuted, fontSize: 13, textAlign: 'center', marginTop: 12, lineHeight: 18 },
  source: { color: '#6f747b', fontSize: 11.5, textAlign: 'center', marginTop: 18, lineHeight: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: C.borderLight, backgroundColor: C.cardAlt },
  chipOn: { backgroundColor: C.accentDim, borderColor: C.accent },
  chipTxt: { color: '#d6d9de', fontSize: 14 },
  chipTxtOn: { color: C.accent, fontWeight: '700' },
  statRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6, gap: 12 },
  statLabel: { flex: 1, color: '#c9cdd3', fontSize: 14 },
  statValue: { maxWidth: '62%', textAlign: 'right', color: C.white, fontSize: 14, fontWeight: '800' },
  primary: { minHeight: 56, borderRadius: 999, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, marginTop: 16 },
  primaryTxt: { color: C.accentText, fontSize: 17, fontWeight: '800' },
  secondary: { minHeight: 50, borderRadius: 999, backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.borderLight, alignItems: 'center', justifyContent: 'center', marginTop: 8, paddingHorizontal: 16 },
  secondaryTxt: { color: C.white, fontSize: 15, fontWeight: '700' },
  linkBtn: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  link: { color: C.accent, fontSize: 14, fontWeight: '700' },
  bar: { height: 8, borderRadius: 4, backgroundColor: '#23252a', overflow: 'hidden', marginTop: 8, marginBottom: 4 },
  barFill: { height: 8, borderRadius: 4, backgroundColor: C.accent },
  marks: { flexDirection: 'row', justifyContent: 'space-between' },
  mark: { color: C.textMuted, fontSize: 11 },
});
