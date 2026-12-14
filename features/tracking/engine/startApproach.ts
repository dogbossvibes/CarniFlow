// ──────────────────────────────────────────────────────────────────────────
// Fährtenansatz-Annäherung (Arming) — REINE, testbare Logik (kein React/Expo).
//
// Die Absuche darf erst beginnen, wenn der Hundeführer den URSPRÜNGLICHEN
// Startpunkt der gelegten Fährte erreicht hat. Während der Navigation dorthin
// läuft die Suchzeit NICHT.
//
// Reparatur (siehe docs/architecture/FAEHRTE_STARTPOINT_GPS_ANALYSIS.md):
//  • KEIN fixer 1,5-m-Radius / 3-m-Accuracy-Zwang mehr (im Feld unerfüllbar).
//  • DYNAMISCHER Startradius, gekoppelt an die real gemeldete horizontale
//    Genauigkeit: effectiveRadius = clamp(acc·FACTOR, MIN, MAX).
//  • Startbereitschaft erst nach mehreren AUFEINANDERFOLGENDEN gültigen Fixes
//    (kein Freigeben durch einen einzelnen GPS-Ausreißer).
//  • Stale-/Ausreißer-Absicherung (Alter, Sprunggeschwindigkeit, Accuracy-Cap).
//
// 20 cm Genauigkeit sind mit reinem Smartphone-GPS NICHT garantierbar — die
// Logik arbeitet ausschließlich mit der GEMELDETEN horizontalAccuracy.
// Nutzt NUR vorhandene GPS-Daten (Position + Genauigkeit) — keine neue Engine.
// ──────────────────────────────────────────────────────────────────────────

// Wie der Startpunkt bestätigt wurde (Runtime-Info; keine DB-Persistenz nötig).
export type StartMode = 'manual-at-start' | 'manual-override' | 'automatic-departure';

export interface ApproachConfig {
  /** Untergrenze des dynamischen Startradius (m). */
  minRadiusM:           number;
  /** Obergrenze des dynamischen Startradius (m). */
  maxRadiusM:           number;
  /** Faktor: Radius = Accuracy · Faktor (dann auf [min,max] geklemmt). */
  accuracyRadiusFactor: number;
  /** Schlechtere gemeldete Genauigkeit als dies → Fix NICHT für Startbereitschaft. */
  maxAccuracyM:         number;
  /** So viele aufeinanderfolgende gültige Fixes → armed (manueller Start möglich). */
  requiredFixes:        number;
  /** Fixes älter als dies gelten als stale und werden verworfen (ms). */
  maxLocationAgeMs:     number;
  /** Sprunggeschwindigkeit zum Vorfix darüber = unplausibel → verworfen (m/s). */
  maxJumpSpeedMps:      number;
}

// Konservative, benannte Standardwerte (keine Magic Numbers in Hook/UI).
export const MIN_START_RADIUS_M      = 3;
export const MAX_START_RADIUS_M      = 12;
export const ACCURACY_RADIUS_FACTOR  = 1.5;
export const MAX_APPROACH_ACCURACY_M = 12;   // acc > 12 m ⇒ noch nicht startbereit (z. B. 15 m)
export const REQUIRED_CONSECUTIVE_FIXES = 3;
export const MAX_LOCATION_AGE_MS     = 5000;
export const MAX_JUMP_SPEED_MPS      = 12;   // ~43 km/h — konsistent mit gpsFilter.MAX_SPEED_MPS

export const DEFAULT_APPROACH_CONFIG: ApproachConfig = {
  minRadiusM:           MIN_START_RADIUS_M,
  maxRadiusM:           MAX_START_RADIUS_M,
  accuracyRadiusFactor: ACCURACY_RADIUS_FACTOR,
  maxAccuracyM:         MAX_APPROACH_ACCURACY_M,
  requiredFixes:        REQUIRED_CONSECUTIVE_FIXES,
  maxLocationAgeMs:     MAX_LOCATION_AGE_MS,
  maxJumpSpeedMps:      MAX_JUMP_SPEED_MPS,
};

// Dynamischer Startradius aus der gemeldeten Genauigkeit. null ⇒ Accuracy unbekannt.
export function effectiveRadiusM(accuracy: number | null | undefined, cfg: ApproachConfig): number | null {
  if (accuracy == null) return null;
  const raw = accuracy * cfg.accuracyRadiusFactor;
  return Math.min(cfg.maxRadiusM, Math.max(cfg.minRadiusM, raw));
}

// Ein GPS-Fix, wie ihn der Hook der reinen Logik übergibt.
export interface ApproachSample {
  distanceM:     number | null;       // Distanz zum gespeicherten Startpunkt (m)
  accuracy:      number | null;       // gemeldete horizontale Genauigkeit (m)
  t:             number;              // ms (now)
  ageMs?:        number | null;       // Alter des Fixes (now − loc.timestamp)
  jumpSpeedMps?: number | null;       // Sprunggeschwindigkeit zum Vorfix (m/s)
}

// Frisch = nicht stale. Unbekanntes Alter wird NICHT als stale gewertet.
export function isFreshFix(ageMs: number | null | undefined, cfg: ApproachConfig): boolean {
  if (ageMs == null) return true;
  return ageMs >= 0 && ageMs <= cfg.maxLocationAgeMs;
}

// Plausible Bewegung. Unbekannte Geschwindigkeit (erster Fix) ist erlaubt.
export function isPlausibleSpeed(jumpSpeedMps: number | null | undefined, cfg: ApproachConfig): boolean {
  if (jumpSpeedMps == null) return true;
  return jumpSpeedMps <= cfg.maxJumpSpeedMps;
}

// Ein Fix ist für die manuelle Startfreigabe gültig, wenn er
//   • eine Genauigkeit hat und diese ≤ maxAccuracyM ist,
//   • frisch (nicht stale) und plausibel (keine unmögliche Sprungdistanz) ist,
//   • innerhalb des DYNAMISCHEN Radius liegt.
export function isEligible(sample: ApproachSample, cfg: ApproachConfig): boolean {
  if (sample.accuracy == null || sample.accuracy > cfg.maxAccuracyM) return false;
  if (sample.distanceM == null) return false;
  if (!isFreshFix(sample.ageMs, cfg)) return false;
  if (!isPlausibleSpeed(sample.jumpSpeedMps, cfg)) return false;
  const r = effectiveRadiusM(sample.accuracy, cfg);
  return r != null && sample.distanceM <= r;
}

export interface ApproachState {
  consecutive: number;   // aufeinanderfolgende gültige Fixes im Radius
  armed:       boolean;  // Startpunkt JETZT erreicht + stabil → manueller Start ist möglich
}

export const INITIAL_APPROACH: ApproachState = { consecutive: 0, armed: false };

/** The broad accuracy-based approach zone is UI-only; spoken "reached" is tighter. */
export function reachedRadiusM(accuracyM: number | null): number | null {
  if (accuracyM == null) return null;
  return Math.min(4, Math.max(2.5, 2.5 + 0.2 * accuracyM));
}

// Feldmeldung 14.12. («Android: dauert zu lange, bis der Ansatz erreicht ist»;
// Entscheid der Nutzerin: Anpassung für Android UND iOS):
// reachedRadiusM rechnet nur die Live-Genauigkeit ein. Der gespeicherte Ansatz
// (Median der ersten guten Fixes beim Legen) hat aber selbst eine Unsicherheit,
// und die Android-Fused-Ortung springt im Stand stärker. Ein Kreis von max. 4 m
// wurde dadurch selten zweimal hintereinander getroffen. Hier zählen beide
// Unsicherheiten zusammen (Wurzel der Quadratsumme), gedeckelt auf 6 m und nie
// kleiner als reachedRadiusM. Zusätzlich nie grösser als die breite Annäherungszone
// (effectiveRadiusM), damit «erreicht» wie bisher immer innerhalb von «nah» liegt.
// Zwei stabile Fixes und alle Frische-/Sprung-/Genauigkeits-Grenzen bleiben unverändert.
export const MAX_REACHED_RADIUS_M = 6;
export const REACHED_UNCERTAINTY_FACTOR = 0.35;

export function approachReachedRadiusM(
  accuracyM: number | null, startAccuracyM?: number | null, cfg: ApproachConfig = DEFAULT_APPROACH_CONFIG,
): number | null {
  const base = reachedRadiusM(accuracyM);
  if (base == null || accuracyM == null) return null;
  const start = startAccuracyM != null && Number.isFinite(startAccuracyM) && startAccuracyM > 0 ? startAccuracyM : 0;
  const combined = Math.hypot(accuracyM, start);
  const zone = effectiveRadiusM(accuracyM, cfg) ?? base;
  return Math.max(base, Math.min(MAX_REACHED_RADIUS_M, zone, 2.5 + REACHED_UNCERTAINTY_FACTOR * combined));
}

export function isStableReachedFix(sample: ApproachSample, cfg: ApproachConfig, radiusM?: number | null): boolean {
  const radius = radiusM === undefined ? reachedRadiusM(sample.accuracy) : radiusM;
  return radius != null && sample.accuracy != null && sample.accuracy <= cfg.maxAccuracyM
    && sample.distanceM != null && sample.distanceM <= radius
    && isFreshFix(sample.ageMs, cfg) && isPlausibleSpeed(sample.jumpSpeedMps, cfg);
}

// Root-Cause-Fix (echtes iPhone, Build 43 — "'Ansatz erreicht' bei ca. 5,9 m,
// unmittelbar danach 'Noch nicht am Startpunkt — ca. 6 m entfernt'"): `armed`
// war bisher ein EINWEG-LATCH ("einmal armed → bleibt armed, kein
// Zurückfallen" — Kommentar/Test existierten explizit dafür), während der
// „Jetzt starten"-Button eine ZWEITE, unabhängige, nicht-sticky Prüfung
// (ehemals classifyManualStart) gegen die AKTUELLE Distanz/Accuracy machte.
// Weil der dynamische Radius mit BESSERER Accuracy paradoxerweise KLEINER
// wird, konnte ein früher (bei schlechterer Accuracy, grösserem Radius)
// erreichtes `armed=true` beliebig lange stehen bleiben, obwohl der Nutzer
// bei einer später gemeldeten besseren Accuracy (kleinerer Radius) längst
// wieder ausserhalb liegt — die Banner-Anzeige log dann objektiv, während der
// Button korrekt ablehnte. Fix: EINE einzige, durchgängig aktuelle Definition
// — `armed` ist nicht mehr sticky, sondern spiegelt live "die letzten
// `requiredFixes` aufeinanderfolgenden Fixes lagen im aktuellen dynamischen
// Radius" wider. Banner UND Button-Gate (run.tsx: handleManualStart) lesen
// beide exakt dasselbe `armed` — sie können nicht mehr widersprüchlich sein.
export function reduceApproach(state: ApproachState, sample: ApproachSample, cfg: ApproachConfig): ApproachState {
  if (isEligible(sample, cfg)) {
    const consecutive = state.consecutive + 1;
    return { consecutive, armed: consecutive >= cfg.requiredFixes };
  }
  return { consecutive: 0, armed: false };
}

// Verbleibende gültige Fixes bis zur stabilen Startbereitschaft.
export function fixesRemaining(state: ApproachState, cfg: ApproachConfig): number {
  return Math.max(0, cfg.requiredFixes - state.consecutive);
}

export const APPROACH_HINT = 'Bitte zum Fährtenansatz gehen. Wähle den Abstand zum Hund und tippe auf Jetzt starten.';

export type StartZonePhase = 'approaching' | 'start_zone_entered' | 'at_start' | 'departed_start' | 'search_started';
export function nextStartZonePhase(previous: StartZonePhase, eligible: boolean, armed: boolean, searchStarted = false): StartZonePhase {
  if (searchStarted) return 'search_started';
  if (previous === 'search_started' || previous === 'departed_start') return previous;
  // Departure needs two stable fixes beyond the reached zone; the hook records
  // those separately. A single GPS outlier must not start the search.
  if (previous === 'at_start' && !eligible) return 'at_start';
  if (previous === 'start_zone_entered' && !eligible) return 'approaching';
  if (armed) return 'at_start';
  if (previous === 'approaching' && eligible) return 'start_zone_entered';
  return previous;
}
