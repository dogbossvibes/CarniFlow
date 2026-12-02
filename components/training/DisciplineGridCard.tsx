import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import { C } from '@/constants/colors';
import { SPARTEN_STIL } from '@/constants/spartenStil';
import { SparteBadge } from '@/components/training/SparteBadge';
import { tapHaptic } from '@/lib/haptics';
import type { Discipline } from '@/constants/disciplines';

// Sparten-Kachel für das 2-Spalten-Raster der Startauswahl.
//
// Feste Sparten (Fährte, Unterordnung …): vollfarbige Verlaufskachel mit dem
// Buchstaben-Icon, gleich wie die Sparten-Liste im Training-Tab (Entscheid
// Nutzerin 2026-12-02, Variante B).
// Eigene Kategorien (`custom:<id>`): dunkle Kachel wie bisher, getragen von
// ihrer selbst gewählten, gespeicherten Farbe (`cat.color`) – unverändert.
export function DisciplineGridCard({
  discipline,
  onPress,
  onEdit,
}: {
  discipline: Discipline;
  onPress: () => void;
  onEdit?: () => void;
}) {
  const { key, label, subtitle, icon, accent } = discipline;
  const stil = key.startsWith('custom:') ? undefined : SPARTEN_STIL[key];

  const editBtn = (color: string) => onEdit ? (
    <TouchableOpacity
      onPress={() => { tapHaptic(); onEdit(); }}
      hitSlop={10}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`${label} bearbeiten`}
    >
      <Ionicons name="create-outline" size={18} color={color} />
    </TouchableOpacity>
  ) : (
    <Ionicons name="chevron-forward" size={18} color={color} />
  );

  if (stil) {
    return (
      <AnimatedPressable
        style={[s.card, s.cardColor]}
        scale={0.97}
        onPress={() => { tapHaptic(); onPress(); }}
        accessibilityRole="button"
        accessibilityLabel={`${label} starten`}
      >
        <LinearGradient
          colors={stil.verlauf}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.4, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <View style={s.topRow}>
          <SparteBadge sparteKey={key} size={52} />
          {editBtn(stil.text)}
        </View>
        <Text style={[s.title, { color: stil.text }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
          {label}
        </Text>
        <Text style={[s.subtitle, s.subtitleColor, { color: stil.text }]} numberOfLines={2}>{subtitle}</Text>
      </AnimatedPressable>
    );
  }

  return (
    <AnimatedPressable
      style={[s.card, { borderColor: `${accent}33` }]}
      scale={0.97}
      onPress={() => { tapHaptic(); onPress(); }}
      accessibilityRole="button"
      accessibilityLabel={`${label} starten`}
    >
      {/* sehr dezenter Glow aus der Ecke (Spartenfarbe, niedrige Deckkraft) */}
      <LinearGradient
        colors={[`${accent}14`, 'transparent']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />

      <View style={s.topRow}>
        <View style={[s.iconWrap, { borderColor: `${accent}55` }]}>
          <Ionicons name={icon} size={24} color={accent} />
        </View>
        {editBtn(C.muted)}
      </View>

      <Text style={s.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
        {label}
      </Text>
      <Text style={s.subtitle} numberOfLines={2}>{subtitle}</Text>
    </AnimatedPressable>
  );
}

const s = StyleSheet.create({
  card: {
    width: '48%',              // zwei Spalten; Container nutzt justifyContent: space-between
    minHeight: 132,
    backgroundColor: C.card,
    borderRadius: 22,
    borderWidth: 1,
    padding: 16,
    gap: 10,
    overflow: 'hidden',
    justifyContent: 'flex-start',
  },
  cardColor: { borderWidth: 0 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  iconWrap: {
    width: 46, height: 46, borderRadius: 14, borderWidth: 1,
    backgroundColor: 'rgba(255,255,255,0.04)',   // dunkler Icon-Container
    alignItems: 'center', justifyContent: 'center',
  },
  title:    { fontSize: 16, color: C.white, fontWeight: '800', letterSpacing: -0.3 },
  subtitle: { fontSize: 12, color: C.muted, fontWeight: '500', lineHeight: 17 },
  subtitleColor: { fontWeight: '600', opacity: 0.78 },
});
