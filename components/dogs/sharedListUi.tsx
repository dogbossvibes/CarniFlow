import type { ReactNode } from 'react';
import { StyleSheet, Text, TouchableOpacity, View, useWindowDimensions, type AccessibilityActionEvent, type AccessibilityActionInfo } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { formatDate } from '@/i18n/format';
import type { ExpiryBadge } from '@/features/dogs/sharing/expiry';

// Bausteine für den Bereich «Geteilt» (Variante A, 12.12.2026): ruhige Liste
// wie in den iOS-Einstellungen bzw. Material-3-Listen. Eine Zeile pro Eintrag,
// farbig nur, was heute oder morgen endet.

export function useBadgeLabel() {
  const { t } = useT();
  return (badge: ExpiryBadge) => badge.kind === 'today' ? t('sharing.endsToday')
    : badge.kind === 'tomorrow' ? t('sharing.endsTomorrow')
    : badge.kind === 'days' ? t('sharing.daysLeft', { count: badge.count })
    : t('sharing.until', { date: formatDate(badge.date) });
}

export function Pill({ label, urgent = false }: { label: string; urgent?: boolean }) {
  return <View style={[ui.pill, urgent && ui.pillUrgent]}><Text style={[ui.pillText, urgent && ui.pillTextUrgent]}>{label}</Text></View>;
}

export function Avatar({ label, tone = 'own', icon }: { label?: string; tone?: 'own' | 'received' | 'success' | 'muted'; icon?: keyof typeof Ionicons.glyphMap }) {
  const color = tone === 'received' ? '#B9C2FF' : tone === 'success' ? '#FFCF66' : tone === 'muted' ? C.muted : C.accent;
  return <View style={[ui.avatar, ui[`avatar_${tone}`]]} importantForAccessibility="no-hide-descendants">
    {icon ? <Ionicons name={icon} size={18} color={color} /> : <Text style={[ui.avatarText, { color }]}>{(label ?? '?').slice(0, 1).toUpperCase()}</Text>}
  </View>;
}

export function ListGroup({ children }: { children: ReactNode }) {
  return <View style={ui.group}>{children}</View>;
}

/** Eine Listenzeile. Bei sehr grosser Schrift rutscht die Marke unter den Text. */
export function ListRow({ first, avatar, title, lines, pill, onPress, accessibilityLabel, chevron = true, dim = false, children, testID, accessibilityActions, onAccessibilityAction }: {
  first?: boolean; avatar: ReactNode; title: string; lines?: (string | null | undefined)[]; pill?: ReactNode; onPress?: () => void;
  accessibilityLabel?: string; chevron?: boolean; dim?: boolean; children?: ReactNode; testID?: string;
  accessibilityActions?: AccessibilityActionInfo[]; onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
}) {
  const { fontScale } = useWindowDimensions();
  const stacked = fontScale >= 1.3;
  const body = <>
    {avatar}
    <View style={ui.textCol}>
      <Text style={ui.rowTitle}>{title}</Text>
      {(lines ?? []).filter(Boolean).map((line, i) => <Text key={i} style={ui.rowSub}>{line}</Text>)}
      {stacked && pill ? <View style={ui.pillStacked}>{pill}</View> : null}
    </View>
    {!stacked && pill ? pill : null}
    {chevron ? <Ionicons name="chevron-forward" size={18} color={C.muted} /> : null}
  </>;
  // Zusatz-Knopf (children) steht unter der Zeile statt darin: so bleibt er für
  // VoiceOver/TalkBack einzeln erreichbar und es gibt keinen Knopf im Knopf.
  const style = [ui.row, !first && !children && ui.rowDivider, dim && ui.dim];
  const row = onPress
    ? <TouchableOpacity testID={testID} style={style} onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel}
      accessibilityActions={accessibilityActions} onAccessibilityAction={onAccessibilityAction}>{body}</TouchableOpacity>
    : <View testID={testID} style={style}>{body}</View>;
  if (!children) return row;
  return <View style={!first && ui.rowDivider}>{row}<View style={ui.rowFooter}>{children}</View></View>;
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <Text style={ui.sectionLabel} accessibilityRole="header">{children}</Text>;
}

export const ui = StyleSheet.create({
  group: { backgroundColor: C.card, borderRadius: 20, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, minHeight: 60 },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.12)' },
  dim: { opacity: 0.6 },
  textCol: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { color: C.white, fontSize: 16, fontWeight: '800' },
  rowSub: { color: C.muted, fontSize: 13, lineHeight: 18 },
  avatar: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  avatar_own: { backgroundColor: 'rgba(0,255,204,0.14)' },
  avatar_received: { backgroundColor: 'rgba(120,135,255,0.18)' },
  avatar_success: { backgroundColor: 'rgba(255,182,72,0.16)' },
  avatar_muted: { backgroundColor: 'rgba(255,255,255,0.08)' },
  avatarText: { fontSize: 15, fontWeight: '900' },
  pill: { borderRadius: 99, paddingHorizontal: 10, paddingVertical: 4, backgroundColor: 'rgba(255,255,255,0.08)', alignSelf: 'center' },
  pillUrgent: { backgroundColor: 'rgba(255,182,72,0.18)' },
  pillText: { color: '#CFD3D6', fontSize: 12, fontWeight: '800' },
  pillTextUrgent: { color: '#FFB648' },
  rowFooter: { paddingLeft: 64, paddingRight: 14, paddingBottom: 10, marginTop: -8 },
  pillStacked: { flexDirection: 'row', marginTop: 6 },
  sectionLabel: { color: C.muted, fontSize: 12, fontWeight: '900', letterSpacing: 1.1, textTransform: 'uppercase', marginTop: 6, marginHorizontal: 4 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,182,72,0.35)', backgroundColor: 'rgba(255,182,72,0.10)', flexWrap: 'wrap' },
  bannerText: { flex: 1, minWidth: 160, color: '#FFCF66', fontSize: 14.5, fontWeight: '800', lineHeight: 20 },
  bannerButton: { borderRadius: 99, backgroundColor: '#FFB648', paddingHorizontal: 14, minHeight: 36, justifyContent: 'center' },
  bannerButtonText: { color: '#000', fontWeight: '900', fontSize: 13 },
});
