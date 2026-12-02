import { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { SPARTEN_STIL } from '@/constants/spartenStil';
import { SparteBadge } from '@/components/training/SparteBadge';
import { tapHaptic } from '@/lib/haptics';
import { useT } from '@/i18n';
import type { Discipline } from '@/constants/disciplines';

// Sparte in der Startauswahl als Klappkarte (Entscheid Nutzerin 2026-12-02,
// Idee B): schmale dunkle Zeile mit Farbstreifen und Buchstabe. Antippen klappt
// sie auf; darin lassen sich Übungen wählen und die Sparte direkt starten.
// Ohne gewählte Übung startet die Sparte wie bisher (Eintrag auf Sparten-Ebene).
//
// Eigene Kategorien (`custom:<id>`) klappen nicht auf: Antippen führt wie
// bisher zur Übungsauswahl der Kategorie. Sie zeigen ihr eigenes Icon in der
// selbst gewählten, gespeicherten Farbe (`cat.color`) – unverändert.
//
// Name bleibt aus Kompatibilität `DisciplineGridCard`.
export function DisciplineGridCard({
  discipline,
  onPress,
  onStartWith,
  open = false,
  onToggle,
  onEdit,
}: {
  discipline: Discipline;
  /** Starten ohne Übung bzw. (eigene Kategorie) Übungsauswahl öffnen. */
  onPress: () => void;
  /** Starten mit den gewählten Übungen (feste Sparten). */
  onStartWith?: (exercises: string[]) => void;
  open?: boolean;
  onToggle?: () => void;
  onEdit?: () => void;
}) {
  const { t } = useT();
  const { key, label, subtitle, icon, accent, exercises } = discipline;
  const custom = key.startsWith('custom:');
  const stil = custom ? undefined : SPARTEN_STIL[key];
  const farbe = stil ? stil.buchstabenFarbe : accent;
  const klappbar = !custom && !!onToggle;
  const [chosen, setChosen] = useState<string[]>([]);
  const choices = exercises.filter(x => x !== 'Eigene Übung');

  const toggleExercise = (name: string) => {
    tapHaptic();
    setChosen(c => (c.includes(name) ? c.filter(x => x !== name) : [...c, name]));
  };
  const start = () => {
    tapHaptic();
    if (chosen.length && onStartWith) onStartWith(chosen);
    else onPress();
  };

  return (
    <View style={s.card}>
      <View style={[s.stripe, { backgroundColor: farbe }]} pointerEvents="none" />
      <TouchableOpacity
        style={s.head}
        activeOpacity={0.8}
        onPress={() => { tapHaptic(); if (klappbar) onToggle?.(); else onPress(); }}
        accessibilityRole="button"
        accessibilityLabel={klappbar ? label : `${label} starten`}
        accessibilityHint={klappbar ? subtitle : undefined}
        accessibilityState={klappbar ? { expanded: open } : undefined}
      >
        {stil ? (
          <SparteBadge sparteKey={key} size={36} borderColor={`${farbe}33`} />
        ) : (
          <View style={[s.iconWrap, { borderColor: `${farbe}55`, backgroundColor: `${farbe}14` }]}>
            <Ionicons name={icon} size={18} color={farbe} />
          </View>
        )}
        <View style={s.tx}>
          <Text style={s.title} numberOfLines={1}>{label}</Text>
          <Text style={s.sub} numberOfLines={1}>{subtitle}</Text>
        </View>
        {onEdit ? (
          <TouchableOpacity
            onPress={() => { tapHaptic(); onEdit(); }}
            hitSlop={10}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`${label} bearbeiten`}
            style={s.edit}
          >
            <Ionicons name="create-outline" size={18} color={C.muted} />
          </TouchableOpacity>
        ) : (
          <Ionicons name={klappbar && open ? 'chevron-down' : 'chevron-forward'} size={18} color={C.muted} />
        )}
      </TouchableOpacity>

      {klappbar && open && (
        <View style={s.body}>
          {choices.length > 0 && (
            <View style={s.chips}>
              {choices.map(name => {
                const on = chosen.includes(name);
                return (
                  <TouchableOpacity
                    key={name}
                    style={[s.chip, on && s.chipOn]}
                    onPress={() => toggleExercise(name)}
                    activeOpacity={0.8}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={name}
                  >
                    <Text style={[s.chipTxt, on && s.chipTxtOn]}>{name}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
          <TouchableOpacity style={s.go} onPress={start} activeOpacity={0.85} accessibilityRole="button" testID={`discipline-start-${key}`}>
            <Ionicons name="play" size={16} color={C.accentText} />
            <Text style={s.goTxt}>{t('training.spartenStartWith', { name: label })}</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    width: '100%',
    backgroundColor: C.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.border,
    overflow: 'hidden',
  },
  stripe:   { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },
  head:     { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 14, paddingRight: 14, paddingVertical: 10 },
  iconWrap: { width: 36, height: 36, borderRadius: 11, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  tx:       { flex: 1, minWidth: 0 },
  title:    { fontSize: 16, color: C.white, fontWeight: '700' },
  sub:      { fontSize: 12.5, color: C.muted, fontWeight: '500', marginTop: 1 },
  edit:     { padding: 4 },
  body:     { paddingHorizontal: 14, paddingBottom: 14, gap: 12 },
  chips:    { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip:     { minHeight: 36, justifyContent: 'center', borderWidth: 1, borderColor: C.borderLight, borderRadius: 999, paddingHorizontal: 12 },
  chipOn:   { backgroundColor: C.accent, borderColor: C.accent },
  chipTxt:  { fontSize: 13, color: C.white, fontWeight: '600' },
  chipTxtOn:{ color: C.accentText, fontWeight: '800' },
  go:       { minHeight: 48, borderRadius: 14, backgroundColor: C.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  goTxt:    { fontSize: 15, color: C.accentText, fontWeight: '800' },
});
