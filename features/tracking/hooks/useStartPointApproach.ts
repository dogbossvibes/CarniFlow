import { useEffect, useRef, useState } from 'react';
import { calculateDistance, type LatLng } from '@/features/tracking/utils/gpsFilter';
import type { SearchRecorder } from '@/features/tracking/hooks/useSearchRecorder';
import {
  DEFAULT_APPROACH_CONFIG, INITIAL_APPROACH, effectiveRadiusM,
  reduceApproach, type ApproachConfig,
  isEligible,
  isStableReachedFix, approachReachedRadiusM,
  nextStartZonePhase, type StartZonePhase,
} from '@/features/tracking/engine/startApproach';

export interface StartApproach {
  position:       LatLng | null;   // aktuelle Position (nur während der Annäherung)
  distanceM:      number | null;   // Live-Distanz zum Fährtenansatz
  accuracy:       number | null;   // gemeldete GPS-Genauigkeit (m)
  radiusM:        number | null;   // aktueller DYNAMISCHER Startradius (m)
  withinRadius:   boolean;         // aktuell im dynamischen Zielradius
  armed:          boolean;         // Startpunkt erreicht + stabil → Absuche darf starten
  fixesRemaining: number;          // verbleibende gültige Fixes bis zur stabilen Startbereitschaft
  phase: StartZonePhase;
  startZoneEnteredAtMs: number | null;
  startReachedAtMs: number | null;
  firstStableFixAtMs: number | null;
  armedAtMs: number | null;
  departedStartAtMs: number | null;
  reason: string | null;
}

export interface ApproachFixEvent {
  tMs: number;
  distanceToStartM: number;
  accuracyM: number | null;
  stable: boolean;
  stableCount: number;
  zone: 'outside' | 'near' | 'reached';
  transition: 'entered_near' | 'entered_reached' | 'departed_reached' | null;
  /** Alter des Fixes beim Eintreffen (ms, now − Fix-Zeit); null = unbekannt. */
  ageMs: number | null;
  /** Verwendeter «erreicht»-Kreis für diesen Fix (m). */
  reachedRadiusM: number | null;
}

const IDLE: StartApproach = {
  position: null, distanceM: null, accuracy: null, radiusM: null,
  withinRadius: false, armed: false, fixesRemaining: DEFAULT_APPROACH_CONFIG.requiredFixes,
  phase: 'approaching', startZoneEnteredAtMs: null, startReachedAtMs: null, firstStableFixAtMs: null,
  armedAtMs: null, departedStartAtMs: null, reason: null,
};

// Beobachtet die Live-Position AUSSCHLIESSLICH während der Annäherung an den
// Fährtenansatz. Liest die ungeglätteten Live-Fixes des Search-Recorders,
// der die Positionsquelle allein besitzt. Kein Start/Stop einer eigenen Quelle.
// Die Bewertung (dynamischer Radius,
// mehrere gültige Fixes, Stale-/Ausreißerfilter) läuft über die reine
// reduceApproach-Logik. Der Absuche-Recorder bleibt während der Annäherung
// ungestartet; nach bestätigtem Erreichen kann die Absuche bei Abbewegung
// automatisch beginnen oder bewusst per Button gestartet werden.
export function useStartPointApproach(
  { active, start, liveFix, config = DEFAULT_APPROACH_CONFIG, onDiagnostic, startAccuracyM = null }:
  { active: boolean; start: LatLng | null; liveFix: SearchRecorder['liveFix']; config?: ApproachConfig;
    onDiagnostic?: (event: ApproachFixEvent) => void;
    /** Genauigkeit des gespeicherten Ansatzes (m); fliesst in den «erreicht»-Kreis ein. */
    startAccuracyM?: number | null },
): StartApproach {
  const [state, setState] = useState<StartApproach>(IDLE);
  const approachRef = useRef(INITIAL_APPROACH);
  const lastFixRef  = useRef<{ lat: number; lng: number; t: number } | null>(null);
  const processedFixRef = useRef<SearchRecorder['liveFix']>(null);
  const phaseRef = useRef<StartApproach['phase']>('approaching');
  const enteredRef = useRef<number | null>(null);
  const reachedRef = useRef<number | null>(null);
  const reachedHitsRef = useRef(0);
  const departHitsRef = useRef(0);
  const stableRef = useRef<number | null>(null);
  const armedRef = useRef<number | null>(null);
  const departedRef = useRef<number | null>(null);
  const onDiagnosticRef = useRef(onDiagnostic);
  // eslint-disable-next-line react-hooks/refs -- vorbestehend seit Production (Lint meldet es erst, weil #626 die Datei anfasst); Ansatz-Logik bewusst unverändert (Tracking)
  onDiagnosticRef.current = onDiagnostic;
  const startLat = start?.lat;
  const startLng = start?.lng;

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- vorbestehend seit Production (Lint meldet es erst, weil #626 die Datei anfasst); Ansatz-Logik bewusst unverändert (Tracking)
    setState(IDLE);
    approachRef.current = INITIAL_APPROACH;
    lastFixRef.current = null;
    processedFixRef.current = null;
    phaseRef.current = 'approaching'; enteredRef.current = null; reachedRef.current = null;
    reachedHitsRef.current = 0; departHitsRef.current = 0;
    stableRef.current = null; armedRef.current = null; departedRef.current = null;
  }, [active, startLat, startLng, config]);

  useEffect(() => {
    if (!active || startLat == null || startLng == null || !liveFix || processedFixRef.current === liveFix) return;
    processedFixRef.current = liveFix;   // UI-Renders zählen denselben Fix nicht erneut.
    const pos: LatLng = { lat: liveFix.lat, lng: liveFix.lng };
    const acc = liveFix.accuracy ?? null;
    const now = Date.now();
    const dist = calculateDistance(pos, { lat: startLat, lng: startLng });
    const ageMs = liveFix.t ? Math.max(0, now - liveFix.t) : null;
    let jumpSpeedMps: number | null = null;
    const prev = lastFixRef.current;
    if (prev) {
      const dt = (now - prev.t) / 1000;
      if (dt > 0) jumpSpeedMps = calculateDistance(pos, { lat: prev.lat, lng: prev.lng }) / dt;
    }
    lastFixRef.current = { lat: pos.lat, lng: pos.lng, t: now };
    const sample = { distanceM: dist, accuracy: acc, t: now, ageMs, jumpSpeedMps };
    const next = reduceApproach(approachRef.current, sample, config);
    approachRef.current = next;
    const r = effectiveRadiusM(acc, config);
    const eligible = isEligible({ distanceM: dist, accuracy: acc, t: now, ageMs, jumpSpeedMps }, config);
    const reachedRadius = approachReachedRadiusM(acc, startAccuracyM, config);
    const reachedFix = isStableReachedFix(sample, config, reachedRadius);
    reachedHitsRef.current = reachedFix ? reachedHitsRef.current + 1 : 0;
    const reached = reachedHitsRef.current >= 2;
    if (reached) reachedRef.current ??= now;
    const departedFix = reachedRef.current != null && reachedRadius != null
      && dist >= reachedRadius + 1.5 && (ageMs == null || ageMs <= config.maxLocationAgeMs)
      && (jumpSpeedMps == null || jumpSpeedMps <= config.maxJumpSpeedMps);
    departHitsRef.current = departedFix ? departHitsRef.current + 1 : 0;
    if (eligible) stableRef.current ??= now;
    const beforePhase = phaseRef.current;
    phaseRef.current = nextStartZonePhase(beforePhase, eligible, reached);
    if (reachedRef.current != null && departHitsRef.current >= 2) phaseRef.current = 'departed_start';
    if (beforePhase === 'approaching' && phaseRef.current === 'start_zone_entered') enteredRef.current = now;
    if (phaseRef.current === 'at_start') armedRef.current ??= now;
    if (phaseRef.current === 'departed_start') departedRef.current ??= now;
    onDiagnosticRef.current?.({ tMs: now, distanceToStartM: dist, accuracyM: acc,
      stable: reachedFix, stableCount: reachedHitsRef.current,
      zone: reached ? 'reached' : eligible ? 'near' : 'outside',
      transition: beforePhase !== 'departed_start' && phaseRef.current === 'departed_start' ? 'departed_reached'
        : beforePhase !== 'at_start' && phaseRef.current === 'at_start' ? 'entered_reached'
        : beforePhase === 'approaching' && phaseRef.current === 'start_zone_entered' ? 'entered_near' : null,
      ageMs, reachedRadiusM: reachedRadius });
    setState({
      position: pos, distanceM: dist, accuracy: acc, radiusM: r,
      withinRadius: r != null && dist <= r, armed: reached,
      fixesRemaining: Math.max(0, 2 - reachedHitsRef.current),
      phase: phaseRef.current, startZoneEnteredAtMs: enteredRef.current, startReachedAtMs: reachedRef.current,
      firstStableFixAtMs: stableRef.current, armedAtMs: armedRef.current,
      departedStartAtMs: departedRef.current,
      reason: eligible ? null : acc == null || acc > config.maxAccuracyM ? 'accuracy' :
        !r || dist > r ? 'outside_zone' : 'stale_or_jump',
    });
  }, [active, startLat, startLng, liveFix, config, startAccuracyM]);

  // Freshness expires independently of deliveries: late callbacks no longer
  // replace liveFix, and a suspended source must not keep start readiness armed.
  useEffect(() => {
    if (!active || startLat == null || startLng == null || !liveFix || !Number.isFinite(liveFix.t)) return;
    const timer = setTimeout(() => {
      approachRef.current = INITIAL_APPROACH;
      reachedHitsRef.current = 0;
      departHitsRef.current = 0;
      reachedRef.current = null; // old arrival cannot authorize a later departure
      phaseRef.current = 'approaching';
      enteredRef.current = null; stableRef.current = null;
      armedRef.current = null; departedRef.current = null;
      setState(previous => ({ ...previous, armed: false, fixesRemaining: 2,
        phase: 'approaching', reason: 'stale_or_jump', startZoneEnteredAtMs: null,
        startReachedAtMs: null, firstStableFixAtMs: null, armedAtMs: null, departedStartAtMs: null }));
      // No synthetic GPS fix, distance update, or departure diagnostic.
    }, Math.max(0, liveFix.t + config.maxLocationAgeMs + 1 - Date.now()));
    return () => clearTimeout(timer);
  }, [active, startLat, startLng, liveFix, config.maxLocationAgeMs]);

  return state;
}
