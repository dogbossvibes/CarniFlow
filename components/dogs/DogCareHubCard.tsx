import { useState } from 'react';
import { LayoutAnimation, Platform, StyleSheet, Text, TouchableOpacity, UIManager, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { formatDate } from '@/i18n/format';
import type { MyShareGrant } from '@/services/myShares';
import { GuideEntryCard } from '@/features/help/guideShare/GuideEntryCard';
import { useRoleGuideT } from '@/features/help/roleGuide/roleGuideI18n';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export interface DogCareHubState {
  loading: boolean;
  error: boolean;
  /** Laufende, sonst nächste geplante Betreuung (Rolle «Betreuung»). */
  care: MyShareGrant | null;
  emergencyActive: boolean;
  /** Vor der Abgabe (11.12.2026): null = noch nicht geladen oder nicht lesbar, dann keine Zeile. */
  prep?: { sheetFilled: boolean | null; activeMeds: number | null };
}

// Betreuung schneller finden (09.12.2026): eigene, aufklappbare Karte im Hundeprofil.
// Führt nur zu den bestehenden Bildschirmen (Freigaben, Steckbrief, Notfallkarte);
// keine eigene Datenhaltung. Nur für eigene Hunde eingeblendet.
// Mit expanded/onToggle steuert das Hundeprofil das Aufklappen (immer nur eine Karte offen);
// ohne diese Props klappt die Karte wie bisher selbst.
export function DogCareHubCard({ state, onStart, onOpenSheet, onOpenEmergency, onOpenShares, onOpenHealth, expanded, onToggle }: {
  state: DogCareHubState;
  expanded?: boolean;
  onToggle?: () => void;
  onStart: () => void;
  onOpenSheet: () => void;
  onOpenEmergency: () => void;
  onOpenShares: () => void;
  onOpenHealth?: () => void;
}) {
  const { t } = useT();
  const [localOpen, setLocalOpen] = useState(false);
  const controlled = typeof expanded === 'boolean' && !!onToggle;
  const open = controlled ? expanded : localOpen;
  const care = state.care;
  const name = care?.personName ?? t('careHub.personFallback');
  const date = (iso: string) => formatDate(new Date(iso));
  const summary = state.loading ? '…'
    : state.error ? t('careHub.unavailable')
    : !care ? t('careHub.none')
    : care.status === 'future' ? t('careHub.planned', { name, date: date(care.startsAt) })
    : care.expiresAt ? t('careHub.activeUntil', { name, date: date(care.expiresAt) })
    : t('careHub.active', { name });
  const toggle = () => {
    if (controlled) { onToggle(); return; }
    if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) UIManager.setLayoutAnimationEnabledExperimental(true);
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setLocalOpen(value => !value);
  };

  return (
    <View style={[s.card, care?.status === 'active' && s.cardActive]}>
      <TouchableOpacity style={s.header} onPress={toggle} activeOpacity={0.86} accessibilityRole="button"
        accessibilityLabel={`${t('careHub.title')}, ${summary}`} accessibilityState={{ expanded: open }}>
        <View style={s.icon}><Ionicons name="hand-left-outline" size={18} color={C.trackPrimary} /></View>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>{t('careHub.title')}</Text>
          <Text style={s.summary} numberOfLines={1}>{summary}</Text>
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={17} color={C.trackTextMut} />
      </TouchableOpacity>
      {open ? (
        <View style={s.body}>
          {care ? (
            <TouchableOpacity style={s.person} onPress={onOpenShares} activeOpacity={0.84} accessibilityRole="button"
              accessibilityLabel={`${summary}, ${t('careHub.change')}`}>
              <View style={s.avatar}><Text style={s.avatarText}>{name.slice(0, 1).toUpperCase()}</Text></View>
              <View style={{ flex: 1 }}>
                <Text style={s.personName} numberOfLines={1}>{name}</Text>
                <Text style={s.summary} numberOfLines={1}>
                  {care.status === 'future' ? t('careHub.plannedAt', { name, date: date(care.startsAt) })
                    : care.expiresAt ? t('careHub.untilOnly', { date: date(care.expiresAt) }) : t('sharing.unlimited')}
                </Text>
              </View>
              <Text style={s.change}>{t('careHub.change')}</Text>
            </TouchableOpacity>
          ) : null}
          {care?.status !== 'active' ? <PrepList state={state} onOpenSheet={onOpenSheet} onOpenEmergency={onOpenEmergency} onOpenHealth={onOpenHealth} /> : null}
          <View style={s.tiles}>
            <Tile icon="add-circle-outline" label={t('careHub.start')} hint={t('careHub.startHint')} onPress={onStart} />
            <Tile icon="document-text-outline" label={t('careHub.sheet')} hint={t('careHub.sheetHint')} onPress={onOpenSheet} />
            <Tile icon="qr-code-outline" label={t('emergency.open')} hint={state.emergencyActive ? t('careHub.emergencyActive') : t('careHub.emergencyHint')} onPress={onOpenEmergency} />
          </View>
          <TouchableOpacity style={s.link} onPress={onOpenShares} activeOpacity={0.84} accessibilityRole="button" accessibilityLabel={t('careHub.allShares')}>
            <Text style={s.linkText}>{t('careHub.allShares')}</Text>
            <Ionicons name="chevron-forward" size={16} color={C.trackPrimary} />
          </TouchableOpacity>
          <CareGuideRow />
        </View>
      ) : null}
    </View>
  );
}

// Zeile «Anleitung Betreuung» (11.12.2026), ausblendbar; eigene Komponente, damit die Karte ohne Anleitungs-Texte testbar bleibt.
function CareGuideRow() {
  const tr = useRoleGuideT();
  return <GuideEntryCard id="care-dog" variant="row" title={tr('entry_care_title')} route="/care-guide"
    shareTitle={tr('msg_care_a')} shareId="betreuung-abgeben" />;
}

// Vor der Abgabe: zeigt nur, was sich aus echten Daten ablesen lässt. Fehlt eine Angabe
// (Ladefehler, offline), fällt die Zeile weg, statt etwas Falsches abzuhaken.
function PrepList({ state, onOpenSheet, onOpenEmergency, onOpenHealth }: {
  state: DogCareHubState; onOpenSheet: () => void; onOpenEmergency: () => void; onOpenHealth?: () => void;
}) {
  const { t } = useT();
  const prep = state.prep;
  if (!prep || state.loading || state.error) return null;
  const rows: { key: string; done: boolean; label: string; action?: string; onPress?: () => void }[] = [];
  if (prep.sheetFilled !== null) rows.push(prep.sheetFilled
    ? { key: 'sheet', done: true, label: t('careHub.prepSheetDone') }
    : { key: 'sheet', done: false, label: t('careHub.prepSheetTodo'), action: t('careHub.prepSheetAction'), onPress: onOpenSheet });
  rows.push(state.emergencyActive
    ? { key: 'emergency', done: true, label: t('careHub.prepEmergencyDone') }
    : { key: 'emergency', done: false, label: t('careHub.prepEmergencyTodo'), action: t('careHub.prepEmergencyAction'), onPress: onOpenEmergency });
  if (prep.activeMeds && prep.activeMeds > 0 && onOpenHealth) {
    rows.push({ key: 'meds', done: false, label: t('careHub.prepMeds', { count: prep.activeMeds }), action: t('careHub.prepMedsAction'), onPress: onOpenHealth });
  }
  return (
    <View style={s.prep} testID="care-prep">
      <Text style={s.prepTitle}>{t('careHub.prepTitle')}</Text>
      {rows.map(row => {
        const content = (
          <>
            <Ionicons name={row.done ? 'checkmark' : 'ellipse-outline'} size={15} color={row.done ? C.trackPrimary : C.trackWarning} />
            <Text style={s.prepLabel} numberOfLines={2}>{row.label}</Text>
            {row.action ? <Text style={s.change}>{row.action} ›</Text> : null}
          </>
        );
        return row.onPress ? (
          <TouchableOpacity key={row.key} style={s.prepRow} onPress={row.onPress} activeOpacity={0.84} accessibilityRole="button"
            accessibilityLabel={`${row.label}, ${row.action}`}>{content}</TouchableOpacity>
        ) : (
          <View key={row.key} style={s.prepRow} accessible accessibilityLabel={row.label}>{content}</View>
        );
      })}
    </View>
  );
}

function Tile({ icon, label, hint, onPress }: { icon: IconName; label: string; hint: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={s.tile} onPress={onPress} activeOpacity={0.84} accessibilityRole="button" accessibilityLabel={`${label}, ${hint}`}>
      <Ionicons name={icon} size={20} color={C.trackPrimary} />
      <Text style={s.tileLabel} numberOfLines={2}>{label}</Text>
      <Text style={s.tileHint} numberOfLines={1}>{hint}</Text>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  card:       { backgroundColor: C.trackCard, borderRadius: 16, borderWidth: 1, borderColor: C.trackBorder, padding: 13, gap: 10, marginBottom: 12 },
  cardActive: { borderColor: C.accentMid },
  header:     { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  icon:       { width: 38, height: 38, borderRadius: 12, backgroundColor: C.accentDim, alignItems: 'center', justifyContent: 'center' },
  title:      { fontSize: 14.5, color: C.trackText, fontWeight: '800' },
  summary:    { fontSize: 11.5, color: C.trackTextSec, fontWeight: '600', marginTop: 2 },
  body:       { gap: 10 },
  person:     { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, borderRadius: 13, borderWidth: 1, borderColor: C.accentMid, backgroundColor: C.accentDim, paddingHorizontal: 11, paddingVertical: 9 },
  avatar:     { width: 32, height: 32, borderRadius: 16, backgroundColor: C.trackCardAlt, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: C.trackPrimary, fontWeight: '900', fontSize: 14 },
  personName: { fontSize: 13.5, color: C.trackText, fontWeight: '800' },
  change:     { fontSize: 12, color: C.trackPrimary, fontWeight: '800' },
  tiles:      { flexDirection: 'row', gap: 8 },
  prep:       { borderRadius: 13, backgroundColor: C.trackCardAlt, paddingHorizontal: 11, paddingVertical: 8, gap: 2 },
  prepTitle:  { fontSize: 10.5, color: C.trackTextMut, fontWeight: '900', letterSpacing: 1, marginBottom: 2 },
  prepRow:    { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 34 },
  prepLabel:  { flex: 1, fontSize: 13, color: C.trackText, fontWeight: '600' },
  tile:       { flex: 1, minHeight: 88, borderRadius: 13, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCardAlt, padding: 10, gap: 4, alignItems: 'center', justifyContent: 'center' },
  tileLabel:  { fontSize: 12, color: C.trackText, fontWeight: '800', textAlign: 'center' },
  tileHint:   { fontSize: 10.5, color: C.trackTextSec, fontWeight: '600', textAlign: 'center' },
  link:       { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: C.trackBorder, paddingHorizontal: 11 },
  linkText:   { flex: 1, fontSize: 12.5, color: C.trackPrimary, fontWeight: '800' },
});
