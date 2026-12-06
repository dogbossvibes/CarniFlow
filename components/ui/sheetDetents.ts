// Panelhöhen für schwebende Live-Panels (rein, getestet).
// Allgemein gehalten: Zughund-Lauf nutzt sie, weitere Live-Screens können folgen.

export type SheetDetent = 'small' | 'medium' | 'large';
const DETENTS: readonly SheetDetent[] = ['small', 'medium', 'large'];

/** Nächste Höhe nach einer Wischgeste (dy < 0 = nach oben). Kleine Gesten ändern nichts. */
export function detentAfterSwipe(current: SheetDetent, dy: number, threshold = 36): SheetDetent {
  const i = DETENTS.indexOf(current);
  if (dy <= -threshold) return DETENTS[Math.min(DETENTS.length - 1, i + 1)];
  if (dy >= threshold) return DETENTS[Math.max(0, i - 1)];
  return current;
}

/** Tippen auf den Griff: klein → mittel → gross → mittel. */
export function detentAfterTap(current: SheetDetent): SheetDetent {
  return current === 'medium' ? 'large' : 'medium';
}
