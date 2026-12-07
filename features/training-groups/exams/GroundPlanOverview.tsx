import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import { C } from '@/constants/colors';
import { contactStyles as cs } from '@/features/contacts/contactStyles';
import type { ClubExamEntry } from '@/features/tracking-exchange/groups/examService';
import type { GeoPoint, GroundField } from '@/features/tracking-exchange/groups/groundService';
import { useWebT } from '@/features/web/webI18n';
import { fieldColor, groundPrintHtml, LAYER_GAP_MIN, planCheck } from './groundPlan';

type Props = {
  title: string; subtitle: string; outline: GeoPoint[]; fields: GroundField[]; permissionOk: boolean; dirty: boolean;
  trackEntries: ClubExamEntry[]; entryOf(id: string | null): ClubExamEntry | null; entryText(e: ClubExamEntry): string;
  memberName(userId: string): string; selected: string | null; onSelect(fieldId: string): void; lang: string;
};

/**
 * Planer im Browser (breiter Bildschirm): alle Felder als Tabelle, Hinweise vor dem Speichern und
 * Druckblatt. Zeigt und druckt nur, was die Leitung ohnehin sieht; speichert nichts.
 */
export function GroundPlanOverview(p: Props) {
  const w = useWebT();
  const [blocked, setBlocked] = useState(false);
  const check = planCheck(p.fields, p.entryOf, p.trackEntries.map(e => e.entryId), p.permissionOk);
  const withStart = p.fields.filter(f => f.entryId).length;
  const dash = '–';

  const print = () => {
    setBlocked(false);
    const html = groundPrintHtml({
      lang: p.lang, title: p.title, subtitle: p.subtitle, outline: p.outline,
      fields: p.fields.map((f, i) => ({ label: f.label, color: fieldColor(i), polygon: f.polygon, start: f.start })),
      rows: p.fields.map((f, i) => {
        const e = p.entryOf(f.entryId);
        return {
          label: f.label, color: fieldColor(i), start: e ? p.entryText(e) : dash, layer: f.layerUserId ? p.memberName(f.layerUserId) : dash,
          layAt: f.layAt || dash, searchAt: f.searchAt || dash, note: f.note ?? '',
        };
      }),
      labels: {
        field: w('colField'), start: w('colStart'), layer: w('colLayer'), layAt: w('colLayAt'), searchAt: w('colSearchAt'), note: '',
        permission: w(p.permissionOk ? 'printPermissionOk' : 'printPermissionOpen'), footer: w('printFooter'),
      },
    });
    const win = typeof window !== 'undefined' ? window.open('', '_blank') : null;
    if (!win) { setBlocked(true); return; }
    // Kein Zugriff der neuen Seite zurück auf den Planer.
    win.opener = null;
    win.document.open(); win.document.write(html); win.document.close();
    win.focus(); win.print();
  };

  const value = (ok: boolean, text: string) => <Text style={[s.val, { color: ok ? C.trackPrimary : C.warning }]}>{text}</Text>;

  return (
    <>
      <AnyvoCard>
        <View style={s.head}>
          <Text style={[cs.section, cs.flex]}>{w('tableTitle')}</Text>
          <Text style={cs.hint}>{w('tableCount', { n: withStart, total: p.fields.length })}</Text>
        </View>
        <View style={[s.tr, s.th]}>
          <Text style={[s.thText, s.cField]}>{w('colField')}</Text>
          <Text style={[s.thText, s.cStart]}>{w('colStart')}</Text>
          <Text style={[s.thText, s.cLayer]}>{w('colLayer')}</Text>
          <Text style={[s.thText, s.cTime]}>{w('colLayAt')}</Text>
          <Text style={[s.thText, s.cTime]}>{w('colSearchAt')}</Text>
        </View>
        {p.fields.map((f, i) => {
          const e = p.entryOf(f.entryId);
          const on = f.fieldId === p.selected;
          return (
            <Pressable key={f.fieldId} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => p.onSelect(f.fieldId)}
              style={[s.tr, on ? s.on : null]} testID={`plan-row-${f.fieldId}`}>
              <View style={[s.cField, s.fieldCell]}><View style={[s.sw, { backgroundColor: fieldColor(i) }]} /><Text style={s.td} numberOfLines={1}>{f.label}</Text></View>
              <Text style={[s.td, s.cStart]} numberOfLines={1}>{e ? p.entryText(e) : dash}</Text>
              <Text style={[s.td, s.cLayer]} numberOfLines={1}>{f.layerUserId ? p.memberName(f.layerUserId) : dash}</Text>
              <Text style={[s.td, s.cTime]}>{f.layAt || dash}</Text>
              <Text style={[s.td, s.cTime]}>{f.searchAt || dash}</Text>
            </Pressable>
          );
        })}
        <Text style={[cs.hint, { marginTop: 8 }]}>{w('tableHint')}</Text>
      </AnyvoCard>

      <AnyvoCard>
        <Text style={cs.section}>{w('checkTitle')}</Text>
        {check.sized > 0 ? <View style={s.kv}><Text style={s.key}>{w('checkSize')}</Text>{value(check.sizedOk === check.sized, `${check.sizedOk} / ${check.sized}`)}</View> : null}
        {check.noEntry > 0 ? <View style={s.kv}><Text style={s.key}>{w('checkNoEntry')}</Text>{value(false, String(check.noEntry))}</View> : null}
        {check.noLayer > 0 ? <View style={s.kv}><Text style={s.key}>{w('checkNoLayer')}</Text>{value(false, String(check.noLayer))}</View> : null}
        {check.openEntries > 0 ? <View style={s.kv}><Text style={s.key}>{w('checkOpenEntries')}</Text>{value(false, String(check.openEntries))}</View> : null}
        {check.layers.map(l => (
          <View key={l.layerUserId} style={s.kv}>
            <Text style={s.key}>{w('checkLayerGap', { name: p.memberName(l.layerUserId), n: l.labels.length })}</Text>
            {value(l.gapMin != null && l.ok, l.gapMin == null ? w('checkGapNone') : `${l.gapMin} min`)}
          </View>
        ))}
        <View style={s.kv}><Text style={s.key}>{w('checkPermission')}</Text>{value(check.permissionOk, w(check.permissionOk ? 'checkYes' : 'checkOpen'))}</View>
        <Text style={[cs.hint, { marginTop: 8 }]}>{w('checkHint', { min: LAYER_GAP_MIN })}</Text>
      </AnyvoCard>

      {Platform.OS === 'web' && p.fields.length > 0 ? (
        <View>
          <Pressable accessibilityRole="button" style={s.print} onPress={print} testID="plan-print">
            <Text style={s.printText}>{w('print')}</Text>
          </Pressable>
          {p.dirty ? <Text style={[cs.hint, { marginTop: 6 }]}>{w('printUnsaved')}</Text> : null}
          {blocked ? <Text style={[cs.body, { color: C.warning, marginTop: 6 }]} accessibilityRole="alert">{w('printBlocked')}</Text> : null}
        </View>
      ) : null}
    </>
  );
}
const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, paddingHorizontal: 6, borderBottomWidth: 1, borderBottomColor: C.border, borderRadius: 6 },
  th: { minHeight: 32, marginTop: 6 },
  thText: { color: C.muted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  on: { backgroundColor: 'rgba(0,255,204,0.10)' },
  td: { color: C.white, fontSize: 13 },
  cField: { width: 72 }, cStart: { flex: 1.4 }, cLayer: { flex: 1 }, cTime: { width: 50 },
  fieldCell: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sw: { width: 11, height: 11, borderRadius: 3 },
  kv: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  key: { flex: 1, color: C.white, fontSize: 13 },
  val: { fontSize: 13, fontWeight: '700' },
  print: { minHeight: 48, borderRadius: 12, borderWidth: 1.5, borderColor: C.trackPrimary, alignItems: 'center', justifyContent: 'center' },
  printText: { color: C.trackPrimary, fontWeight: '800', fontSize: 15 },
});
