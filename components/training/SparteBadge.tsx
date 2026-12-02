import { Platform, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { sparteStil } from '@/constants/spartenStil';

// Sparten-Icon als Buchstabe (Entscheid Nutzerin 2026-12-02): dunkle Kachel,
// Buchstabe in der hellen Spartenfarbe, schmale hohe Schrift.
// Keine eigene Schriftdatei nötig: iOS hat «Avenir Next Condensed» eingebaut,
// Android die schmale Systemschrift (Roboto Condensed). «Eigene» zeigt den Stern.

const FONT = Platform.select({
  ios: { fontFamily: 'AvenirNextCondensed-Heavy', fontWeight: undefined },
  android: { fontFamily: 'sans-serif-condensed', fontWeight: '700' as const },
  default: { fontFamily: undefined, fontWeight: '800' as const },
});

export const BADGE_BG = '#16181b';

export function SparteBadge({ sparteKey, size = 52, borderColor }: { sparteKey: string; size?: number; borderColor?: string }) {
  const stil = sparteStil(sparteKey);
  const two = (stil.buchstabe?.length ?? 0) > 1;
  return (
    <View
      style={[s.tile, { width: size, height: size, borderRadius: Math.round(size * 0.3) }, borderColor ? { borderColor, borderWidth: 1 } : null]}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      {stil.buchstabe ? (
        <Text
          style={[s.txt, FONT, { color: stil.buchstabenFarbe, fontSize: size * (two ? 0.5 : 0.68), letterSpacing: two ? -0.5 : 0 }]}
          allowFontScaling={false}
          numberOfLines={1}
        >
          {stil.buchstabe}
        </Text>
      ) : (
        <Ionicons name="star" size={Math.round(size * 0.5)} color={stil.buchstabenFarbe} />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  tile: {
    backgroundColor: BADGE_BG,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  txt: { includeFontPadding: false, textAlign: 'center' },
});
