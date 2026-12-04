import { Image, type ImageSourcePropType, StyleSheet, View } from 'react-native';

// Sparten-Icon als Bild (Entscheid Nutzerin 2026-12-03, «umsetzen ganz»):
// matte, erhabene Kachel in der Sparten-Farbe mit hellem Symbol, ohne Hund.
// Löst die Buchstaben-Kacheln ab. Die Bilder sind 200 × 200 px; die Kachel
// selbst nimmt 80 % ein (Rand = weicher Schatten). Darum wird das Bild um
// den Faktor 1.25 grösser gezeichnet, damit die Kachel genau `size` misst.
// Unbekannte Schlüssel fallen auf «Eigene» (Stern) zurück.

export const SPARTEN_BILD: Record<string, ImageSourcePropType> = {
  faehrte: require('@/assets/images/sparten/faehrte.png'),
  mantrailing: require('@/assets/images/sparten/mantrailing.png'),
  unterordnung: require('@/assets/images/sparten/unterordnung.png'),
  mondioring: require('@/assets/images/sparten/mondioring.png'),
  agility: require('@/assets/images/sparten/agility.png'),
  schutzdienst: require('@/assets/images/sparten/schutzdienst.png'),
  obedience: require('@/assets/images/sparten/obedience.png'),
  rally: require('@/assets/images/sparten/rally.png'),
  zughund: require('@/assets/images/sparten/zughund.png'),
  eigene: require('@/assets/images/sparten/eigene.png'),
};

const SCALE = 1024 / 820;

export function sparteBild(key: string): ImageSourcePropType {
  return SPARTEN_BILD[key] ?? SPARTEN_BILD.eigene;
}

// `borderColor` bleibt aus Kompatibilität in der Signatur; die Bild-Kachel
// hat ihren eigenen Rand und braucht keinen zusätzlichen.
export function SparteBadge({ sparteKey, size = 52 }: { sparteKey: string; size?: number; borderColor?: string }) {
  const img = size * SCALE;
  const off = (size - img) / 2;
  return (
    <View
      style={[s.box, { width: size, height: size }]}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      testID={`sparte-badge-${SPARTEN_BILD[sparteKey] ? sparteKey : 'eigene'}`}
    >
      <Image source={sparteBild(sparteKey)} style={{ position: 'absolute', width: img, height: img, left: off, top: off }} resizeMode="contain" />
    </View>
  );
}

const s = StyleSheet.create({
  box: { overflow: 'visible' },
});
