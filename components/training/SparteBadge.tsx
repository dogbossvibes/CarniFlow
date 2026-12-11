import { Image, type ImageSourcePropType, StyleSheet, View } from 'react-native';
import { DISCIPLINES } from '@/constants/disciplines';

// Sparten-Icon als Bild: dunkle, glänzende Glaskachel mit leuchtendem
// Mint-Buchstaben-Kürzel (F, U, SD, MT, O, RO, A, MD, Z, E). Entscheid
// Nutzerin 2026-12-11 (Variante «B Dunkles Glas», alle Sparten in Mint;
// die Spartenfarbe bleibt im Streifen der Karte). Quelle der Bilder:
// Projektordner icons/quelle/gen-app-pngs.js. Die Bilder sind 300 × 300 px;
// die Kachel selbst nimmt 80 % ein (Rand = Schatten und Glow). Darum wird das Bild um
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

/** true, wenn es für diesen Sparten-Schlüssel ein eigenes Bild gibt. */
export function hatSparteBild(key: string | null | undefined): key is string {
  return !!key && Object.prototype.hasOwnProperty.call(SPARTEN_BILD, key);
}

/** Schlüssel einer festen Sparte zu ihrem Namen; eigene Kategorien → null. */
export function sparteKeyVonLabel(label: string): string | null {
  const key = DISCIPLINES.find(d => d.label === label)?.key;
  return hatSparteBild(key) ? key : null;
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
