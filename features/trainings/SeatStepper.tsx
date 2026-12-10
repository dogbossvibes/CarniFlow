import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { haptic } from '@/lib/haptics';

export const SEAT_QUICK = [6, 8, 10, 12, 15, 20] as const;

/** Nächster Wert innerhalb 1..max. */
export function stepSeats(value: number, delta: number, max: number): number {
  return Math.max(1, Math.min(max, value + delta));
}

/**
 * Plätze pro Termin: grosse Zahl mit Minus und Plus, häufige Zahlen zum Antippen und ein
 * Schalter «Unbegrenzt» (Mockup terminumfrage/mockup-neue-termine.png, Bild 3).
 * value null = unbegrenzt. Gedrückt halten zählt weiter.
 */
export function SeatStepper({
  value, onChange, max = 200, fallback = 10, unitLabel, unlimitedLabel, minusLabel, plusLabel, testID = 'seats',
}: {
  value: number | null;
  onChange: (next: number | null) => void;
  max?: number;
  /** Zahl, mit der die Auswahl beginnt, wenn «Unbegrenzt» ausgeschaltet wird. */
  fallback?: number;
  unitLabel: string;
  unlimitedLabel: string;
  minusLabel: string;
  plusLabel: string;
  testID?: string;
}) {
  // Letzte Zahl merken, damit «Unbegrenzt» aus und wieder ein nichts verliert.
  const [last, setLast] = useState(value ?? fallback);
  const current = useRef(value ?? last);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = () => { if (timer.current) { clearInterval(timer.current); timer.current = null; } };
  useEffect(() => { current.current = value ?? last; }, [value, last]);
  useEffect(() => stop, []);

  const set = (n: number) => { current.current = n; setLast(n); onChange(n); };
  const step = (delta: number) => {
    const next = stepSeats(current.current, delta, max);
    if (next !== current.current) set(next);
  };
  const hold = (delta: number) => { stop(); timer.current = setInterval(() => step(delta), 110); };
  const unlimited = value === null;
  const shown = value ?? last;

  const btn = (delta: number, icon: 'remove' | 'add', label: string, off: boolean) => (
    <TouchableOpacity style={[s.btn, (off || unlimited) && s.btnOff]} disabled={off || unlimited}
      onPress={() => { haptic.light(); step(delta); }} onLongPress={() => hold(delta)} onPressOut={stop} delayLongPress={350}
      accessibilityRole="button" accessibilityLabel={label} testID={`${testID}-${delta < 0 ? 'minus' : 'plus'}`}>
      <Ionicons name={icon} size={26} color={off || unlimited ? C.subtle : C.accent} />
    </TouchableOpacity>
  );

  return (
    <View>
      <View style={s.row} accessibilityRole="adjustable" accessibilityValue={{ min: 1, max, now: shown, text: unlimited ? unlimitedLabel : String(shown) }}>
        {btn(-1, 'remove', minusLabel, shown <= 1)}
        <View style={s.mid}>
          <Text style={[s.num, unlimited && s.numOff]} testID={`${testID}-value`}>{unlimited ? '∞' : String(shown)}</Text>
          <Text style={s.unit} numberOfLines={1}>{unlimited ? unlimitedLabel : unitLabel}</Text>
        </View>
        {btn(1, 'add', plusLabel, shown >= max)}
      </View>
      <View style={s.quick}>
        {SEAT_QUICK.map(n => {
          const on = !unlimited && shown === n;
          return (
            <TouchableOpacity key={n} style={[s.q, on && s.qOn]} onPress={() => set(n)} accessibilityRole="radio"
              accessibilityState={{ selected: on }} testID={`${testID}-quick-${n}`}>
              <Text style={[s.qTxt, on && s.qTxtOn]}>{String(n)}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <View style={s.switchRow}>
        <Text style={s.switchTxt}>{unlimitedLabel}</Text>
        <Switch value={unlimited} onValueChange={v => onChange(v ? null : last)} trackColor={{ true: C.accent }}
          accessibilityLabel={unlimitedLabel} testID={`${testID}-unlimited`} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 10, gap: 10 },
  btn: { width: 52, height: 52, borderRadius: 16, backgroundColor: C.accentDim, alignItems: 'center', justifyContent: 'center' },
  btnOff: { backgroundColor: C.cardAlt },
  mid: { flex: 1, alignItems: 'center' },
  num: { fontSize: 34, lineHeight: 40, color: C.white, fontWeight: '900' },
  numOff: { color: C.textMuted },
  unit: { fontSize: 12, color: C.textMuted },
  quick: { flexDirection: 'row', gap: 6, marginTop: 8 },
  q: { flex: 1, minHeight: 40, borderRadius: 12, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  qOn: { borderColor: C.accent, backgroundColor: C.accentDim },
  qTxt: { fontSize: 14, color: C.white, fontWeight: '700' },
  qTxtOn: { color: C.accent },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, marginTop: 4 },
  switchTxt: { flex: 1, fontSize: 14, color: C.white, fontWeight: '700' },
});
