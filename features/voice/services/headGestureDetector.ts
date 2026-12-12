// Kopfgesten-Erkennung (Nicken = Ja, Kopfschütteln = Nein) aus Ohrhörer-Winkeln.
//
// Bewusst streng, weil «Ja» eine Aufnahme beendet:
//   • Ein «Ausschlag» beginnt, wenn der Kopf mehr als START_DEG von der Ruhelage
//     abweicht, und endet, wenn er wieder unter END_DEG zurück ist.
//   • Er zählt nur, wenn er schnell ist (≤ MAX_SWING_MS), weit genug geht
//     (≥ MIN_PEAK_DEG) und klar in einer Richtung liegt (die andere Achse bleibt klein).
//   • Nicken = ZWEI schnelle Rauf-runter-Ausschläge innerhalb von NOD_WINDOW_MS.
//     Ein einzelner Blick auf den Boden reicht nie.
//   • Kopfschütteln = Ausschlag nach einer Seite, dann nach der anderen, innerhalb
//     von SHAKE_WINDOW_MS. Ein einzelnes Wegdrehen (zum Hund schauen) reicht nie.
//   • Langsame Bewegungen, Gehen (wenige Grad) und Neigen zur Schulter zählen nicht.
// Reine Logik ohne Gerät, damit sie in Jest geprüft werden kann.

export interface HeadAngles { t: number; pitch: number; yaw: number }   // Radiant
export type HeadGestureEvent = 'nod_partial' | 'nod' | 'shake';

export const HEAD_GESTURE_TUNING = {
  START_DEG: 9,
  END_DEG: 4,
  MIN_PEAK_DEG: 11,
  MAX_SWING_MS: 900,
  /** Andere Achse darf höchstens so viel (Anteil der Haupt-Achse) mitbewegen. */
  MAX_CROSS_RATIO: 0.6,
  NOD_WINDOW_MS: 2200,
  SHAKE_WINDOW_MS: 1400,
  /** Ruhelage folgt langsam, solange der Kopf ruhig ist (gegen Drift). */
  REST_FOLLOW: 0.05,
} as const;

const DEG = 180 / Math.PI;

/** Winkel-Differenz in Grad, sauber über ±180° hinweg. */
function diffDeg(a: number, b: number): number {
  let d = (a - b) * DEG;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

interface Swing { axis: 'pitch' | 'yaw'; start: number; peak: number; sign: number; crossPeak: number }

export class HeadGestureDetector {
  private rest: { pitch: number; yaw: number } | null = null;
  private swing: Swing | null = null;
  private nods: number[] = [];                                    // Endzeiten gültiger Nick-Ausschläge
  private lastYawSwing: { end: number; sign: number } | null = null;
  private done = false;

  constructor(private readonly tune = HEAD_GESTURE_TUNING) {}

  reset(): void {
    this.rest = null; this.swing = null; this.nods = []; this.lastYawSwing = null; this.done = false;
  }

  /** Einen Messwert verarbeiten. Gibt höchstens ein Ereignis zurück; nach «nod»/«shake» ist Schluss. */
  push(s: HeadAngles): HeadGestureEvent | null {
    if (this.done) return null;
    if (!Number.isFinite(s.pitch) || !Number.isFinite(s.yaw) || !Number.isFinite(s.t)) return null;
    if (!this.rest) { this.rest = { pitch: s.pitch, yaw: s.yaw }; return null; }
    const T = this.tune;
    const dp = diffDeg(s.pitch, this.rest.pitch);
    const dy = diffDeg(s.yaw, this.rest.yaw);

    if (!this.swing) {
      const ap = Math.abs(dp), ay = Math.abs(dy);
      if (ap < T.START_DEG && ay < T.START_DEG) {
        // Ruhig: Ruhelage langsam nachführen (Drift, Kopf leicht anders gehalten).
        this.rest.pitch += (dp / DEG) * T.REST_FOLLOW;
        this.rest.yaw += (dy / DEG) * T.REST_FOLLOW;
        return null;
      }
      const axis = ap >= ay ? 'pitch' : 'yaw';
      const main = axis === 'pitch' ? dp : dy;
      this.swing = { axis, start: s.t, peak: Math.abs(main), sign: Math.sign(main), crossPeak: axis === 'pitch' ? ay : ap };
      return null;
    }

    const sw = this.swing;
    const main = sw.axis === 'pitch' ? dp : dy;
    const cross = Math.abs(sw.axis === 'pitch' ? dy : dp);
    sw.peak = Math.max(sw.peak, Math.abs(main));
    sw.crossPeak = Math.max(sw.crossPeak, cross);
    // Bei einem Kopfschütteln geht es oft direkt von links nach rechts durch die
    // Mitte, ohne dort zu verweilen: Vorzeichenwechsel beendet den Ausschlag auch.
    const crossedOver = sw.axis === 'yaw' && Math.sign(main) === -sw.sign && Math.abs(main) >= T.START_DEG;
    if (Math.abs(main) > T.END_DEG && !crossedOver) {
      if (s.t - sw.start > T.MAX_SWING_MS * 2) this.swing = null;   // zu langsam / Kopf bleibt weg: verwerfen
      return null;
    }

    // Ausschlag zu Ende.
    this.swing = null;
    const valid = s.t - sw.start <= T.MAX_SWING_MS && sw.peak >= T.MIN_PEAK_DEG && sw.crossPeak <= sw.peak * T.MAX_CROSS_RATIO;
    let event: HeadGestureEvent | null = null;
    if (valid && sw.axis === 'pitch') {
      this.nods = this.nods.filter(e => s.t - e <= T.NOD_WINDOW_MS);
      this.nods.push(s.t);
      event = this.nods.length >= 2 ? 'nod' : 'nod_partial';
    } else if (valid && sw.axis === 'yaw') {
      const prev = this.lastYawSwing;
      if (prev && prev.sign === -sw.sign && s.t - prev.end <= T.SHAKE_WINDOW_MS) event = 'shake';
      this.lastYawSwing = { end: s.t, sign: sw.sign };
    }
    if (crossedOver) {
      // Direkt den Gegen-Ausschlag beginnen.
      this.swing = { axis: 'yaw', start: s.t, peak: Math.abs(main), sign: Math.sign(main), crossPeak: Math.abs(dp) };
    }
    if (event === 'nod' || event === 'shake') this.done = true;
    return event;
  }
}
