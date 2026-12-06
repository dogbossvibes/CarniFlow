import { createElement } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';

// Browser-Variante von DateField (Planer auf planer.anyvo.app). Der native Picker
// (@react-native-community/datetimepicker) hat im Browser keine Oberfläche; dort öffnete das
// Feld nichts. Hier nutzt das Feld die Datums-/Zeitauswahl des Browsers (<input type="date|time">),
// gleiche Schnittstelle wie DateField.tsx. Tippen ist erlaubt, Kalender/Uhr öffnet der Browser.

const pad = (n: number) => String(n).padStart(2, '0');
const toInputDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toInputTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Wert aus dem Eingabefeld in ein Date übernehmen; die jeweils andere Hälfte (Zeit bzw. Datum) bleibt erhalten. */
export function applyWebInput(raw: string, mode: 'date' | 'time', base: Date | null): Date | null {
  const next = new Date((base ?? new Date()).getTime());
  if (mode === 'date') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    if (!m) return null;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    next.setFullYear(y, mo - 1, d);
    if (next.getFullYear() !== y || next.getMonth() !== mo - 1 || next.getDate() !== d) return null;
    return next;
  }
  const m = /^(\d{2}):(\d{2})/.exec(raw);
  if (!m) return null;
  const [h, mi] = [Number(m[1]), Number(m[2])];
  if (h > 23 || mi > 59) return null;
  next.setHours(h, mi, 0, 0);
  return next;
}

export function DateField({
  value, onChange, label, placeholder, maximumDate, minimumDate, onClear, style, mode = 'date',
}: {
  value: Date | null;
  onChange: (d: Date) => void;
  label?: string;
  placeholder?: string;
  maximumDate?: Date;
  minimumDate?: Date;
  onClear?: () => void;
  style?: StyleProp<ViewStyle>;
  mode?: 'date' | 'time';
  stabilizeIOSBounds?: boolean;
}) {
  const { t } = useT();
  const isTime = mode === 'time';
  const ph = placeholder ?? (isTime ? t('date.chooseTime') : t('date.chooseDate'));
  const toInput = isTime ? toInputTime : toInputDate;

  const input = createElement('input', {
    type: isTime ? 'time' : 'date',
    value: value ? toInput(value) : '',
    min: !isTime && minimumDate ? toInputDate(minimumDate) : undefined,
    max: !isTime && maximumDate ? toInputDate(maximumDate) : undefined,
    step: isTime ? 300 : undefined,
    'aria-label': label ?? ph,
    'data-testid': 'date-field',
    onChange: (e: { target: { value: string } }) => {
      const d = applyWebInput(e.target.value, mode, value);
      if (d) onChange(d);
    },
    // Ein Klick irgendwo ins Feld öffnet die Auswahl des Browsers (wo unterstützt).
    onClick: (e: { currentTarget: { showPicker?: () => void } }) => {
      try { e.currentTarget.showPicker?.(); } catch { /* ältere Browser: Feld bleibt tippbar */ }
    },
    style: {
      flex: 1, minWidth: 0, minHeight: 46, background: 'transparent', border: 'none', outline: 'none',
      color: value ? C.white : C.textMuted, fontSize: 15, fontWeight: 600, fontFamily: 'inherit',
      colorScheme: 'dark', cursor: 'pointer', padding: 0,
    },
  });

  return (
    <View style={style}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <View style={s.field}>
        <View style={s.fieldBody}>
          <Ionicons accessible={false} name={isTime ? 'time-outline' : 'calendar-outline'} size={18} color={C.accent} />
          {input}
        </View>
        {value && onClear ? (
          <Pressable style={s.clearButton} onPress={onClear}
            accessibilityRole="button" accessibilityLabel={[t('common.delete'), label ?? ph].join(': ')}>
            <Ionicons accessible={false} name="close-circle" size={18} color={C.textMuted} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  label:      { fontSize: 10, color: C.textMuted, fontWeight: '700', letterSpacing: 1.4, textTransform: 'uppercase', marginBottom: 8 },
  field:      { minHeight: 48, flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.border, paddingHorizontal: 14 },
  fieldBody:  { flex: 1, minWidth: 0, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10 },
  clearButton:{ minWidth: 48, minHeight: 48, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
});
