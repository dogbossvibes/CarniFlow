import { useWindowDimensions } from 'react-native';

// Breite Bildschirme: aufgeklapptes Falthandy, iPhone Duo innen, Tablet, Querformat.
//
// Android 16 ignoriert auf Geräten ab 600 dp kleinster Breite die Hochformat-
// Sperre (ab Android 17 ohne Ausweg). ANYVO wird dort gedreht und gestreckt.
// Ab dieser Breite ordnen wir Inhalte nebeneinander an, statt eine Handy-Spalte
// in die Breite zu ziehen. Auf dem Handy (unter 600) bleibt alles wie bisher.
//
// Massgebend ist die aktuelle Fensterbreite (nicht das Gerät): Im geteilten
// Bildschirm oder beim Zuklappen wechselt die Anordnung automatisch zurück.
export const WIDE_MIN_WIDTH = 600;

// Breite der Navigationsleiste links (statt Tab-Leiste unten).
export const SIDE_RAIL_WIDTH = 84;

// Live-Ansicht im Querformat: Breite der Werte-Spalte rechts und die
// Mindestbreite, die für die Karte links übrig bleiben muss.
export const LIVE_SIDE_PANEL_WIDTH = 380;
export const LIVE_SIDE_MIN_MAP_WIDTH = 320;

export function isWideWidth(width: number): boolean {
  return width >= WIDE_MIN_WIDTH;
}

// Werte-Spalte rechts in der Live-Ansicht (Fährte legen). Nur wenn der
// Bildschirm breit UND quer ist und die Karte daneben genug Platz hat;
// sonst null = bisheriges Glas-Panel unten über die ganze Breite.
export function liveSidePanel(
  width: number,
  height: number,
): { left: number; width: number } | null {
  if (!isWideWidth(width) || width <= height) return null;
  if (width - LIVE_SIDE_PANEL_WIDTH - 16 < LIVE_SIDE_MIN_MAP_WIDTH) return null;
  return { left: width - LIVE_SIDE_PANEL_WIDTH - 8, width: LIVE_SIDE_PANEL_WIDTH };
}

// Teilt die (vom Nutzer sortierte) Widget-Liste in zwei Spalten, ohne die
// Reihenfolge zu ändern: erste Hälfte links, Rest rechts. Gelesen wird
// links von oben nach unten, dann rechts — die Reihenfolge aus «Anpassen»
// bleibt also erhalten.
export function splitIntoColumns<T>(items: readonly T[]): [T[], T[]] {
  const leftCount = Math.ceil(items.length / 2);
  return [items.slice(0, leftCount), items.slice(leftCount)];
}

export function useWideLayout() {
  const { width, height } = useWindowDimensions();
  return { wide: isWideWidth(width), width, height };
}
