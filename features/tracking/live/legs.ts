// Schenkel und Gegenstände für die Live-Ansicht beim Legen (rein, getestet).
// Nur Anzeige: liest die bereits gesetzten Marker, verändert nichts an der Aufnahme.

export interface LiveLeg { index: number; steps: number; running: boolean }

/**
 * Schenkel aus den Winkel-Schritten. Ein Schenkel endet an jedem Winkel, der
 * letzte läuft bis zum aktuellen Schritt. Unsortierte oder doppelte Werte
 * werden geordnet; negative Längen gibt es nicht.
 */
export function layLegs(cornerSteps: readonly number[], currentStep: number): LiveLeg[] {
  const corners = cornerSteps.filter(n => Number.isFinite(n)).map(n => Math.max(0, n)).sort((a, b) => a - b);
  const bounds = [0, ...corners, Math.max(currentStep, corners[corners.length - 1] ?? 0)];
  const legs: LiveLeg[] = [];
  for (let i = 1; i < bounds.length; i++) {
    legs.push({ index: i, steps: Math.max(0, Math.round(bounds[i] - bounds[i - 1])), running: i === bounds.length - 1 });
  }
  return legs;
}

/** Länge des Schenkels, der mit Winkel Nr. `n` (1-basiert) abgeschlossen wurde. */
export function closedLegSteps(cornerSteps: readonly number[], n: number): number | null {
  const sorted = cornerSteps.filter(x => Number.isFinite(x)).slice().sort((a, b) => a - b);
  if (n < 1 || n > sorted.length) return null;
  return Math.max(0, Math.round(sorted[n - 1] - (n > 1 ? sorted[n - 2] : 0)));
}

/** Breite des Balkens (0…1) relativ zum längsten Schenkel. */
export function legBarFraction(steps: number, legs: readonly LiveLeg[]): number {
  const max = Math.max(1, ...legs.map(l => l.steps));
  return Math.max(0.03, Math.min(1, steps / max));
}
