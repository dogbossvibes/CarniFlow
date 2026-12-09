import { useFabBottom } from '@/hooks/useFabBottom';
import { useActiveTraining } from '@/stores/activeTraining';
import { useActiveFaehrtenList } from '@/features/tracking/hooks/useActiveFaehrte';

// Unterer Freiraum für scrollende Inhalte der Tab-Seiten.
//
// Über der Tab-Leiste schwebt global (components/QuickAddSheet) entweder der
// Schnellbutton oder eine Live-Leiste: «N aktive Fährte(n)» bzw. das laufende
// Training (beide höchstens ~64 pt hoch). Feste Abstände (120 pt) reichten nur
// für die Tab-Leiste, die Live-Leiste verdeckte dann die letzte Karte einer Liste.
// Dieser Hook liefert den Abstand, der das Listenende IMMER über alle schwebenden
// Elemente scrollen lässt. Ohne Live-Leiste bleibt der bisherige Mindestwert.
export const LIVE_BAR_SPACE = 76; // Leistenhöhe (max. 64) + 12 pt Luft

export function useTabContentBottomInset(minimum = 120): number {
  const fabBottom = useFabBottom();              // Tab-Leiste + 16 pt
  const { unitId } = useActiveTraining();
  const tracks = useActiveFaehrtenList();
  const liveBar = !!unitId || tracks.length > 0;
  return Math.max(minimum, fabBottom + (liveBar ? LIVE_BAR_SPACE : 0) + 16);
}
