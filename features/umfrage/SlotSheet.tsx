import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { C } from '@/constants/colors';
import { AnyvoBottomSheet } from '@/components/ui/AnyvoBottomSheet';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { DateField } from '@/components/ui/DateField';
import { formatDate, formatNumber } from '@/i18n/format';
import type { NeuerTermin } from '@/types/umfrage';
import { useUmfrageT } from './i18n';
import {
  addMinutes, chDate, dayStrip, durationOf, END_STEPS, fmtHM, minutesOf, parseCh, START_TIMES, timeDate,
} from './createModel';
import { AddressInput } from '@/features/address-search/AddressInput';

/**
 * Ein Termin in einem Blatt von unten: Tag, Von, Bis und (in der Umfrage) Ort antippen
 * (Mockups terminumfrage/mockup-terminumfrage.png und mockup-neue-termine.png, je Bild 2). Ersetzt die halb breiten
 * Drehräder, bei denen die Minuten abgeschnitten wurden.
 */
export function SlotSheet({
  visible, initial, nr, taken, places, now, onClose, onSave, title, showPlace = true, defaultMinutes = 120, note,
}: {
  visible: boolean;
  /** Bestehender Vorschlag beim Bearbeiten, sonst null. */
  initial: NeuerTermin | null;
  nr: number;
  /** Tage (TT.MM.JJJJ), die schon einen Vorschlag haben: Punkt in der Tagesleiste. */
  taken: readonly string[];
  places: readonly string[];
  now: number;
  onClose: () => void;
  onSave: (slot: NeuerTermin, another: boolean) => void;
  /** Eigener Titel (z. B. «Termin 4» bei festen Terminen), sonst «Vorschlag {nr}». */
  title?: string;
  /** Ort im Blatt wählen (Umfrage). Feste Termine haben einen Treffpunkt für alle. */
  showPlace?: boolean;
  /** Vorgeschlagene Länge für einen neuen Termin in Minuten, null = kein Ende. */
  defaultMinutes?: number | null;
  /** Kurzer Hinweis unter «Bis». */
  note?: string;
}) {
  const t = useUmfrageT();
  return (
    <AnyvoBottomSheet visible={visible} onClose={onClose} title={title ?? t('slotTitle', { nr })} keyboardAware closeButton>
      {visible ? <Body key={`${nr}-${initial?.datum ?? ''}-${initial?.von ?? ''}`} initial={initial} taken={taken} places={places} now={now} onSave={onSave}
        showPlace={showPlace} defaultMinutes={defaultMinutes} note={note} /> : null}
    </AnyvoBottomSheet>
  );
}

/** Ende: Länge in Minuten (eine der Auswahlen), kein Ende, oder eigene Uhrzeit. */
type End = number | 'none' | 'custom';

function Body({ initial, taken, places, now, onSave, showPlace, defaultMinutes, note }: {
  initial: NeuerTermin | null; taken: readonly string[]; places: readonly string[]; now: number;
  onSave: (slot: NeuerTermin, another: boolean) => void;
  showPlace: boolean; defaultMinutes: number | null; note?: string;
}) {
  const t = useUmfrageT();
  const [datum, setDatum] = useState(initial?.datum ?? '');
  const [von, setVon] = useState(initial?.von ?? '');
  // Bestehendes Ende bleibt erhalten: passt es zu keiner Auswahl, gilt es als eigene Uhrzeit.
  const [end, setEnd] = useState<End>(() => {
    if (!initial) return defaultMinutes === null ? 'none' : (END_STEPS as readonly number[]).includes(defaultMinutes) ? defaultMinutes : 'custom';
    if (!initial.bis || initial.bis === initial.von) return 'none';
    return durationOf(initial.von, initial.bis) ?? 'custom';
  });
  const [customBis, setCustomBis] = useState(() => (initial ? initial.bis : defaultMinutes !== null ? `+${defaultMinutes}` : ''));
  const [ort, setOrt] = useState(initial?.ort ?? '');
  const [otherTime, setOtherTime] = useState(() => !!initial?.von && !(START_TIMES as readonly string[]).includes(initial.von));

  const days = useMemo(() => {
    const strip = dayStrip(now);
    const picked = parseCh(datum);
    // Ein gewählter Tag ausserhalb der Leiste (z. B. beim Bearbeiten) steht vorne.
    return picked && !strip.some(d => chDate(d) === datum) ? [picked, ...strip] : strip;
  }, [now, datum]);

  // Eigene Länge aus dem letzten Termin («+75») folgt dem Beginn, eine eigene Uhrzeit bleibt fest.
  const customEnd = customBis.startsWith('+') ? addMinutes(von, Number(customBis.slice(1))) : customBis;
  const bis = end === 'none' ? von : end === 'custom' ? customEnd : addMinutes(von, end);
  const startMin = minutesOf(von);
  const endMin = minutesOf(bis);
  const endOk = end === 'none' || (startMin !== null && endMin !== null && endMin > startMin);
  const ready = !!parseCh(datum) && startMin !== null && endOk;
  const length = startMin !== null && endMin !== null && endMin > startMin ? endMin - startMin : null;
  const picked = parseCh(datum);
  const summary = ready && picked
    ? `${formatDate(picked, { weekday: 'short', day: '2-digit', month: '2-digit' })} · ${von}${bis && bis !== von ? ` – ${bis}` : ''}`
    : startMin !== null && !endOk ? t('slotEndAfter') : t('slotIncomplete');
  const save = (another: boolean) => { if (ready) onSave({ datum, von, bis, ort: ort.trim() }, another); };

  return (
    <ScrollView style={s.body} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <Text style={s.label}>{t('slotDay')}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.strip} keyboardShouldPersistTaps="handled">
        {days.map(d => {
          const ch = chDate(d);
          const on = ch === datum;
          const first = d.getDate() === 1;
          return (
            <TouchableOpacity key={ch} style={[s.day, on && s.dayOn]} onPress={() => setDatum(ch)} testID={`slot-day-${ch}`}
              accessibilityRole="radio" accessibilityState={{ selected: on }}
              accessibilityLabel={formatDate(d, { weekday: 'long', day: 'numeric', month: 'long' })}>
              <Text style={[s.dayWd, on && s.dayOnTxt]}>{formatDate(d, first ? { month: 'short' } : { weekday: 'short' }).replace('.', '').toUpperCase()}</Text>
              <Text style={[s.dayNr, on && s.dayOnTxt]}>{d.getDate()}</Text>
              <View style={[s.dot, taken.includes(ch) && !on && s.dotOn]} />
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      {taken.length > 0 ? <Text style={s.legend}>{`● ${t('slotTaken')}`}</Text> : null}

      <Text style={s.label}>{t('slotStart')}</Text>
      <View style={s.grid}>
        {START_TIMES.map(hm => {
          const on = !otherTime && von === hm;
          return (
            <TouchableOpacity key={hm} style={[s.time, on && s.chipOn]} onPress={() => { setVon(hm); setOtherTime(false); }} testID={`slot-time-${hm}`}
              accessibilityRole="radio" accessibilityState={{ selected: on }}>
              <Text style={[s.timeTxt, on && s.chipOnTxt]}>{hm}</Text>
            </TouchableOpacity>
          );
        })}
        <TouchableOpacity style={[s.time, otherTime && s.chipOn]} onPress={() => setOtherTime(true)} accessibilityRole="radio" accessibilityState={{ selected: otherTime }}>
          <Text style={[s.timeTxt, otherTime && s.chipOnTxt]} numberOfLines={1}>{otherTime && von ? von : t('slotOtherTime')}</Text>
        </TouchableOpacity>
      </View>
      {/* Eigene Uhrzeit: Feld über die ganze Breite, damit das Drehrad vollständig sichtbar ist. */}
      {otherTime ? <DateField mode="time" value={timeDate(von)} onChange={d => setVon(fmtHM(d))} style={s.otherField} /> : null}

      <Text style={s.label}>{t('slotEnd')}</Text>
      <View style={s.grid}>
        {END_STEPS.map(min => {
          const on = end === min;
          return (
            <TouchableOpacity key={min} style={[s.time, on && s.chipOn]} onPress={() => setEnd(min)} testID={`slot-end-${min}`}
              accessibilityRole="radio" accessibilityState={{ selected: on }}>
              <Text style={[s.timeTxt, on && s.chipOnTxt]} numberOfLines={1}>{startMin !== null ? addMinutes(von, min) : t('slotHours', { h: formatNumber(min / 60) })}</Text>
            </TouchableOpacity>
          );
        })}
        <TouchableOpacity style={[s.time, end === 'custom' && s.chipOn]} onPress={() => setEnd('custom')} testID="slot-end-custom"
          accessibilityRole="radio" accessibilityState={{ selected: end === 'custom' }}>
          <Text style={[s.timeTxt, end === 'custom' && s.chipOnTxt]} numberOfLines={1}>{end === 'custom' && customEnd ? customEnd : t('slotOtherTime')}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[s.time, s.timeWide, end === 'none' && s.chipOn]} onPress={() => setEnd('none')} testID="slot-end-none"
          accessibilityRole="radio" accessibilityState={{ selected: end === 'none' }}>
          <Text style={[s.timeTxt, end === 'none' && s.chipOnTxt]} numberOfLines={1}>{t('slotNoEnd')}</Text>
        </TouchableOpacity>
      </View>
      {end === 'custom' ? <DateField mode="time" value={timeDate(customEnd)} onChange={d => setCustomBis(fmtHM(d))} style={s.otherField} /> : null}
      {note ? <Text style={s.legend}>{note}</Text> : null}

      {showPlace ? (
        <>
          <Text style={s.label}>{t('slotPlace')}</Text>
          {places.length > 0 ? (
            <View style={[s.chips, { marginBottom: 8 }]}>
              {places.map(p => {
                const on = ort.trim() === p;
                return (
                  <TouchableOpacity key={p} style={[s.chip, on && s.chipOn]} onPress={() => setOrt(on ? '' : p)} accessibilityRole="button" accessibilityState={{ selected: on }}>
                    <Text style={[s.chipTxt, on && s.chipOnTxt]} numberOfLines={1}>{p}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}
          <AddressInput style={s.input} value={ort} onChangeText={setOrt} maxLength={80} placeholder={t('slotPlacePlaceholder')}
            placeholderTextColor={C.textPlaceholder} accessibilityLabel={t('slotPlace')} testID="slot-place" />
        </>
      ) : null}

      <View style={[s.summary, ready && s.summaryOn]}>
        <Text style={[s.summaryTxt, !ready && s.summaryMuted]}>{summary}</Text>
        {ready && (length !== null || ort.trim()) ? (
          <Text style={s.summarySub} numberOfLines={1}>
            {[length !== null ? t('slotHours', { h: formatNumber(length / 60) }) : null, ort.trim() || null].filter(Boolean).join(' · ')}
          </Text>
        ) : null}
      </View>
      <View style={s.actions}>
        <AnyvoButton label={t('slotAnother')} variant="secondary" onPress={() => save(true)} disabled={!ready} style={s.flex} />
        <AnyvoButton label={t('slotApply')} onPress={() => save(false)} disabled={!ready} style={s.flex} />
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  body: { flexGrow: 0, flexShrink: 1 },
  content: { paddingBottom: 12 },
  label: { fontSize: 11, color: C.muted, fontWeight: '800', letterSpacing: 1.2, marginTop: 14, marginBottom: 8, textTransform: 'uppercase' },
  strip: { gap: 6 },
  day: { width: 48, height: 64, borderRadius: 14, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  dayOn: { backgroundColor: C.accent, borderColor: C.accent },
  dayWd: { fontSize: 10, color: C.textMuted, fontWeight: '800' },
  dayNr: { fontSize: 17, color: C.white, fontWeight: '800', marginTop: 2 },
  dayOnTxt: { color: C.accentText },
  dot: { width: 5, height: 5, borderRadius: 3, marginTop: 3, backgroundColor: 'transparent' },
  dotOn: { backgroundColor: C.warning },
  legend: { fontSize: 11, color: C.textMuted, marginTop: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  time: { width: '23.5%', minHeight: 44, borderRadius: 12, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  timeTxt: { fontSize: 14, color: C.white, fontWeight: '700' },
  timeWide: { width: '49%' },
  otherField: { marginTop: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, justifyContent: 'center', maxWidth: '100%' },
  chipTxt: { fontSize: 13, color: C.textMuted, fontWeight: '700' },
  chipOn: { borderColor: C.accent, backgroundColor: C.accentDim },
  chipOnTxt: { color: C.accent },
  input: { minHeight: 48, backgroundColor: C.input, borderRadius: 14, borderWidth: 1, borderColor: C.border, paddingHorizontal: 14, color: C.white, fontSize: 15 },
  summary: { marginTop: 14, borderRadius: 14, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, padding: 12 },
  summaryOn: { borderColor: C.accentMid },
  summaryTxt: { fontSize: 15, color: C.white, fontWeight: '800' },
  summaryMuted: { color: C.textMuted, fontWeight: '600', fontSize: 13 },
  summarySub: { fontSize: 12, color: C.textMuted, marginTop: 2 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 12 },
});
