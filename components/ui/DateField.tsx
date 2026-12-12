import { useEffect, useMemo, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { useT, type AppLocale } from '@/i18n';
import { formatDate } from '@/i18n/format';
import {
  initialMonth, isDayAllowed, monthAllowed, monthWeeks, quickDays, resolveQuickMode, sameDay, validDateOrNull, withDay, yearAllowed, yearPageStart,
  type QuickKey, type QuickMode,
} from './dateFieldModel';

// Wiederverwendbares Datums-/Zeitfeld, CH-Format.
// Datum (Entscheid 12.12.2026, Mockup datumseingabe/): Schnellwahl-Chips («Heute», «Gestern» …)
// für die häufigen Fälle, dahinter ein Monatskalender in ANYVO-Optik, der direkt unter dem Feld
// aufgeht (auch in Blättern, auf Tablet und Falthandy). Monat/Jahr antippen springt zur Jahres-
// und Monatsauswahl, damit auch alte Daten (Geburtsdatum) schnell erreichbar sind.
// Gleich auf iOS und Android, kein nativer Picker mehr für Datumswerte: das alte iOS-Problem
// mit wiederverwendeten UIDatePicker-Grenzen (Medikamente) kann damit nicht mehr auftreten.
// Zeit: unverändert der native Picker (Android = Uhr-Dialog, iOS = Walze unter dem Feld).

function fmtDate(d: Date): string {
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
}
function fmtTime(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const QUICK_LABEL: Record<QuickKey, 'date.today' | 'date.yesterday' | 'date.dayBefore' | 'date.tomorrow'> = {
  today: 'date.today', yesterday: 'date.yesterday', dayBefore: 'date.dayBefore', tomorrow: 'date.tomorrow',
};

type Props = {
  value: Date | null;
  onChange: (d: Date) => void;
  label?: string;
  placeholder?: string;
  maximumDate?: Date;
  minimumDate?: Date;
  onClear?: () => void;
  style?: StyleProp<ViewStyle>;
  mode?: 'date' | 'time';
  /**
   * Schnellwahl beim Datum: 'past' = Heute/Gestern/Vorgestern, 'future' = Heute/Morgen,
   * 'none' = nur Feld + Kalender (z. B. Geburtsdatum). Standard: aus den Grenzen abgeleitet.
   */
  quick?: QuickMode | 'auto';
  /** Früher für den nativen iOS-Datumspicker nötig; mit dem eigenen Kalender ohne Wirkung. */
  stabilizeIOSBounds?: boolean;
};

export function DateField(props: Props) {
  // Ungültige Daten nie formatieren (Intl wirft sonst): wie leer anzeigen, Grenzen ignorieren.
  const safe: Props = {
    ...props,
    value: validDateOrNull(props.value),
    maximumDate: validDateOrNull(props.maximumDate) ?? undefined,
    minimumDate: validDateOrNull(props.minimumDate) ?? undefined,
  };
  return safe.mode === 'time' ? <TimeField {...safe} /> : <DateOnlyField {...safe} />;
}

// ── Datum: Chips + Kalender ────────────────────────────────────────────────

function DateOnlyField({ value, onChange, label, placeholder, maximumDate, minimumDate, onClear, style, quick = 'auto' }: Props) {
  const { t, locale: appLocale } = useT();
  const locale: AppLocale = appLocale || 'de';
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => setOpen(false));
    return () => sub.remove();
  }, []);
  const now = new Date();
  const quickList = quickDays(resolveQuickMode(quick, now, minimumDate, maximumDate), now, minimumDate, maximumDate);
  const ph = placeholder ?? t('date.chooseDate');
  const isQuick = !!value && quickList.some(q => sameDay(q.day, value));

  const pick = (y: number, m: number, d: number) => {
    onChange(withDay(value ?? new Date(), y, m, d));
    setOpen(false);
  };
  const toggle = () => { Keyboard.dismiss(); setOpen(o => !o); };
  const longDate = (d: Date) => formatDate(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }, locale);
  const shortDate = (d: Date) => formatDate(d, d.getFullYear() === now.getFullYear()
    ? { weekday: 'short', day: 'numeric', month: 'short' }
    : { day: 'numeric', month: 'short', year: 'numeric' }, locale);

  const clear = value && onClear ? (
    <Pressable style={s.clearButton} onPress={e => { e.stopPropagation(); setOpen(false); onClear(); }}
      accessibilityRole="button" accessibilityLabel={[t('common.delete'), label ?? ph, fmtDate(value)].join(': ')}>
      <Ionicons accessible={false} name="close-circle" size={18} color={C.textMuted} />
    </Pressable>
  ) : null;

  return (
    <View style={style}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      {quickList.length ? (
        <>
          <View style={s.chips}>
            {quickList.map(q => {
              const on = !!value && sameDay(q.day, value);
              return (
                <Pressable key={q.key} testID={`date-quick-${q.key}`} style={[s.chip, on && s.chipOn]}
                  onPress={() => { Keyboard.dismiss(); pick(q.day.getFullYear(), q.day.getMonth(), q.day.getDate()); }}
                  accessibilityRole="button" accessibilityState={{ selected: on }}
                  accessibilityLabel={[label, t(QUICK_LABEL[q.key])].filter(Boolean).join(': ')}>
                  {on ? <Ionicons accessible={false} name="checkmark" size={15} color={C.accentText} /> : null}
                  <Text style={[s.chipTxt, on && s.chipTxtOn]}>{t(QUICK_LABEL[q.key])}</Text>
                </Pressable>
              );
            })}
            <Pressable testID="date-field" style={[s.chip, value && !isQuick ? s.chipOn : s.chipOther]} onPress={toggle}
              accessibilityRole="button" accessibilityState={{ expanded: open, selected: !!value && !isQuick }}
              accessibilityLabel={[label, value && !isQuick ? fmtDate(value) : t('date.other')].filter(Boolean).join(': ')}>
              <Ionicons accessible={false} name="calendar-outline" size={15} color={value && !isQuick ? C.accentText : C.accent} />
              <Text style={[s.chipTxt, value && !isQuick ? s.chipTxtOn : s.chipTxtOther]}>{value && !isQuick ? shortDate(value) : t('date.other')}</Text>
            </Pressable>
          </View>
          <View style={s.hintRow}>
            <Text style={[s.hint, !value && s.hintEmpty]} numberOfLines={1}>{value ? longDate(value) : ph}</Text>
            {clear}
          </View>
        </>
      ) : (
        <View style={s.field}>
          <Pressable style={s.fieldBody} onPress={toggle} testID="date-field" accessibilityRole="button"
            accessibilityLabel={[label, value ? fmtDate(value) : ph].filter(Boolean).join(': ')} accessibilityState={{ expanded: open }}>
            <Ionicons accessible={false} name="calendar-outline" size={18} color={C.accent} />
            <Text style={[s.value, !value && s.placeholder]} numberOfLines={1}>{value ? fmtDate(value) : ph}</Text>
            {!clear ? <Ionicons accessible={false} name={open ? 'chevron-up' : 'chevron-down'} size={16} color={C.muted} /> : null}
          </Pressable>
          {clear}
        </View>
      )}
      {open ? <MonthCalendar value={value} min={minimumDate} max={maximumDate} locale={locale} onPick={pick} startInYears={quick === 'none' && !value} /> : null}
    </View>
  );
}

type View3 = 'days' | 'months' | 'years';

function MonthCalendar({ value, min, max, locale, onPick, startInYears = false }: {
  value: Date | null; min?: Date; max?: Date; locale: AppLocale; onPick: (y: number, m: number, d: number) => void;
  /** Ohne Wert direkt mit der Jahresauswahl beginnen (Geburtsdatum liegt meist Jahre zurück). */
  startInYears?: boolean;
}) {
  const { t } = useT();
  const now = new Date();
  const [shown, setShown] = useState(() => initialMonth(value, now, min, max));
  const [view, setView] = useState<View3>(startInYears ? 'years' : 'days');
  const [yearPage, setYearPage] = useState(() => yearPageStart(shown.year));
  const weekdays = useMemo(
    // 01.01.2024 war ein Montag → Mo … So in der App-Sprache.
    () => Array.from({ length: 7 }, (_, i) => formatDate(new Date(2024, 0, 1 + i), { weekday: 'short' }, locale).replace('.', '').slice(0, 2)),
    [locale],
  );
  const monthName = (m: number, style: 'long' | 'short') => formatDate(new Date(2024, m, 1), { month: style }, locale);
  const title = formatDate(new Date(shown.year, shown.month, 1), { month: 'long', year: 'numeric' }, locale);

  const step = (dir: -1 | 1) => {
    if (view === 'years') { setYearPage(p => p + dir * 12); return; }
    if (view === 'months') { setShown(sh => ({ ...sh, year: sh.year + dir })); return; }
    setShown(sh => {
      const d = new Date(sh.year, sh.month + dir, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  };
  const canStep = (dir: -1 | 1) => {
    if (view === 'years') {
      const edge = dir < 0 ? yearPage - 1 : yearPage + 12;
      return yearAllowed(edge, min, max);
    }
    if (view === 'months') return yearAllowed(shown.year + dir, min, max);
    const d = new Date(shown.year, shown.month + dir, 1);
    return monthAllowed(d.getFullYear(), d.getMonth(), min, max);
  };
  const headerLabel = view === 'years' ? `${yearPage} – ${yearPage + 11}` : view === 'months' ? String(shown.year) : title;

  return (
    <View style={s.cal} testID="date-calendar">
      <View style={s.calHead}>
        <Pressable style={s.calTitle} onPress={() => { setYearPage(yearPageStart(shown.year)); setView(v => (v === 'days' ? 'years' : 'days')); }}
          accessibilityRole="button" accessibilityLabel={`${headerLabel}. ${t('date.pickMonthYear')}`} testID="date-calendar-title">
          <Text style={s.calTitleTxt}>{headerLabel}</Text>
          <Ionicons accessible={false} name={view === 'days' ? 'chevron-down' : 'chevron-up'} size={14} color={C.accent} />
        </Pressable>
        <View style={s.calNav}>
          {([-1, 1] as const).map(dir => {
            const ok = canStep(dir);
            return (
              <Pressable key={dir} style={s.navBtn} disabled={!ok} onPress={() => step(dir)} testID={dir < 0 ? 'date-calendar-prev' : 'date-calendar-next'}
                accessibilityRole="button" accessibilityState={{ disabled: !ok }}
                accessibilityLabel={t(dir < 0 ? 'date.previous' : 'date.next')}>
                <Ionicons accessible={false} name={dir < 0 ? 'chevron-back' : 'chevron-forward'} size={20} color={ok ? C.accent : C.subtle} />
              </Pressable>
            );
          })}
        </View>
      </View>

      {view === 'days' ? (
        <>
          <View style={s.row}>
            {weekdays.map((w, i) => <Text key={i} style={s.weekday} accessible={false}>{w}</Text>)}
          </View>
          {monthWeeks(shown.year, shown.month).map((week, wi) => (
            <View key={wi} style={s.row}>
              {week.map((d, di) => {
                if (d === null) return <View key={di} style={s.cell} />;
                const day = new Date(shown.year, shown.month, d);
                const ok = isDayAllowed(day, min, max);
                const sel = !!value && sameDay(day, value);
                const today = sameDay(day, now);
                return (
                  <Pressable key={di} style={s.cell} disabled={!ok} onPress={() => onPick(shown.year, shown.month, d)} testID={`date-day-${d}`}
                    accessibilityRole="button" accessibilityState={{ disabled: !ok, selected: sel }}
                    accessibilityLabel={formatDate(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }, locale)}>
                    <View style={[s.dayDot, sel && s.daySel]}>
                      <Text style={[s.dayTxt, today && s.dayToday, !ok && s.dayOff, sel && s.daySelTxt]}>{d}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </>
      ) : view === 'years' ? (
        <View style={s.grid}>
          {Array.from({ length: 12 }, (_, i) => yearPage + i).map(y => {
            const ok = yearAllowed(y, min, max);
            const sel = y === shown.year;
            return (
              <Pressable key={y} style={[s.gridCell, sel && s.gridSel]} disabled={!ok} testID={`date-year-${y}`}
                onPress={() => { setShown(sh => ({ ...sh, year: y })); setView('months'); }}
                accessibilityRole="button" accessibilityState={{ disabled: !ok, selected: sel }} accessibilityLabel={String(y)}>
                <Text style={[s.gridTxt, !ok && s.dayOff, sel && s.daySelTxt]}>{y}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <View style={s.grid}>
          {Array.from({ length: 12 }, (_, m) => m).map(m => {
            const ok = monthAllowed(shown.year, m, min, max);
            // Nur den tatsächlich gewählten Monat hervorheben, nicht den zuletzt angezeigten.
            const sel = !!value && value.getFullYear() === shown.year && value.getMonth() === m;
            return (
              <Pressable key={m} style={[s.gridCell, sel && s.gridSel]} disabled={!ok} testID={`date-month-${m}`}
                onPress={() => { setShown(sh => ({ ...sh, month: m })); setView('days'); }}
                accessibilityRole="button" accessibilityState={{ disabled: !ok, selected: sel }} accessibilityLabel={`${monthName(m, 'long')} ${shown.year}`}>
                <Text style={[s.gridTxt, !ok && s.dayOff, sel && s.daySelTxt]}>{monthName(m, 'short').replace('.', '')}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

// ── Zeit: nativer Picker (unverändert) ─────────────────────────────────────

function TimeField({ value, onChange, label, placeholder, maximumDate, minimumDate, onClear, style }: Props) {
  const { t } = useT();
  const [showIOS, setShowIOS] = useState(false);
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => setShowIOS(false));
    return () => sub.remove();
  }, []);
  const ph = placeholder ?? t('date.chooseTime');

  const open = () => {
    const base = value ?? new Date();
    Keyboard.dismiss();
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: base, mode: 'time', is24Hour: true, maximumDate, minimumDate, display: 'default',
        onChange: (e, d) => { if (e.type === 'set' && d) onChange(d); },
      });
    } else {
      setShowIOS(s => !s);
    }
  };

  return (
    <View style={style}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <View style={s.field}>
        <Pressable style={s.fieldBody} onPress={open} testID="date-field" accessibilityRole="button" accessibilityLabel={[label, value ? fmtTime(value) : ph].filter(Boolean).join(': ')} accessibilityState={{ expanded: showIOS }}>
          <Ionicons accessible={false} name="time-outline" size={18} color={C.accent} />
          <Text style={[s.value, !value && s.placeholder]} numberOfLines={1}>{value ? fmtTime(value) : ph}</Text>
          {!(value && onClear) && <Ionicons accessible={false} name={showIOS ? 'chevron-up' : 'chevron-down'} size={16} color={C.muted} />}
        </Pressable>
        {value && onClear ? (
          <Pressable style={s.clearButton} onPress={e => { e.stopPropagation(); onClear(); }}
            accessibilityRole="button" accessibilityLabel={[t('common.delete'), label ?? ph, fmtTime(value)].join(': ')}>
            <Ionicons accessible={false} name="close-circle" size={18} color={C.textMuted} />
          </Pressable>
        ) : null}
      </View>

      {Platform.OS === 'ios' && showIOS && (
        <View style={s.iosWrap}>
          <DateTimePicker
            value={value ?? new Date()} mode="time" display="spinner"
            is24Hour
            maximumDate={maximumDate}
            minimumDate={minimumDate}
            themeVariant="dark"
            onChange={(e, d) => { if (e.type === 'set' && d) onChange(d); }}
            style={{ alignSelf: 'stretch' }}
          />
          <Pressable style={s.done} onPress={() => setShowIOS(false)} accessibilityRole="button">
            <Text style={s.doneTxt}>{t('common.done')}</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  label:      { fontSize: 10, color: C.textMuted, fontWeight: '700', letterSpacing: 1.4, textTransform: 'uppercase', marginBottom: 8 },
  field:      { minHeight: 48, flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.border, paddingHorizontal: 14 },
  fieldBody:  { flex: 1, minWidth: 0, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10 },
  clearButton:{ minWidth: 48, minHeight: 48, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  value:      { flex: 1, minWidth: 0, paddingVertical: 14, fontSize: 15, color: C.white, fontWeight: '600' },
  placeholder:{ color: C.textMuted, fontWeight: '500' },
  // Chips: mindestens 44 hoch (Tippen, Augen-/Schaltersteuerung), umbrechen auf schmalen Geräten.
  chips:      { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip:       { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, borderRadius: 22, backgroundColor: C.card, borderWidth: 1, borderColor: C.borderLight },
  chipOn:     { backgroundColor: C.accent, borderColor: C.accent },
  chipOther:  { borderStyle: 'dashed', borderColor: C.accentMid },
  chipTxt:    { fontSize: 15, color: C.white, fontWeight: '600' },
  chipTxtOn:  { color: C.accentText, fontWeight: '800' },
  chipTxtOther:{ color: C.accent, fontWeight: '700' },
  hintRow:    { flexDirection: 'row', alignItems: 'center', minHeight: 30 },
  hint:       { flex: 1, minWidth: 0, fontSize: 13, color: C.textMuted, marginTop: 6 },
  hintEmpty:  { fontStyle: 'italic' },
  // Kalender: direkt unter dem Feld, auf breiten Geräten nicht übermässig gross.
  cal:        { marginTop: 8, padding: 10, backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.borderLight, width: '100%', maxWidth: 420 },
  calHead:    { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  calTitle:   { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 6 },
  calTitleTxt:{ fontSize: 16, color: C.white, fontWeight: '700', textTransform: 'capitalize' },
  calNav:     { flexDirection: 'row' },
  navBtn:     { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  row:        { flexDirection: 'row' },
  weekday:    { flex: 1, textAlign: 'center', fontSize: 11, color: C.textMuted, fontWeight: '700', paddingVertical: 6, textTransform: 'capitalize' },
  cell:       { flex: 1, height: 44, alignItems: 'center', justifyContent: 'center' },
  dayDot:     { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  daySel:     { backgroundColor: C.accent },
  dayTxt:     { fontSize: 15, color: C.white, fontWeight: '500' },
  dayToday:   { color: C.accent, fontWeight: '800' },
  dayOff:     { color: C.subtle },
  daySelTxt:  { color: C.accentText, fontWeight: '800' },
  grid:       { flexDirection: 'row', flexWrap: 'wrap', paddingVertical: 4 },
  gridCell:   { width: '33.333%', height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24 },
  gridSel:    { backgroundColor: C.accent },
  gridTxt:    { fontSize: 15, color: C.white, fontWeight: '600', textTransform: 'capitalize' },
  iosWrap:    { backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.border, marginTop: 8, padding: 6 },
  done:       { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-end', paddingHorizontal: 16, paddingVertical: 8 },
  doneTxt:    { fontSize: 15, color: C.accent, fontWeight: '800' },
});
