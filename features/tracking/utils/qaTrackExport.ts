// QA-Export einer gelegten Fährte — anonymisiert, für Regressions-Fixtures.
//
// Zweck: die echten Punktfolgen eines Feldtests so aus dem Gerät holen, dass
// der UNVERÄNDERTE Detector sie später exakt reproduzieren kann — ohne dass
// ein einziger echter Standort den Weg in den Testbestand findet.
//
// Anonymisierung: der erste Punkt wird zum Ursprung, alles Weitere sind
// lokale x/y-Meter (x = Ost, y = Nord), Zeitstempel relativ zum ersten Punkt.
// Die Geometrie bleibt damit vollständig erhalten, der Ort geht vollständig
// verloren. Es gibt keine Rückrechnung ohne den Startpunkt — und der ist im
// Export nicht enthalten.
//
// Diese Datei verändert NICHTS an der Erkennung: keine Schwellen, keine
// Klassen, keine Fenster, keine Fusion. Sie liest nur.

import type { QaSearchDiagnostics } from '@/features/tracking/utils/qaSearchCapture';
import type { BackgroundLayDiagnostics } from './backgroundLayDiagnostics';
import { assertQaRecordingEvidence, type QaRecordingEvidence } from './qaRecordingEvidence';
import { assertRecordingProvenance } from './diagnosticProvenance';
import type {
  QaSessionCapture, QaCapturePoint, QaMarkerSource, QaDistanceScale, QaAutoDiagnostic, QaTurnFusion, QaImuOnlyEvent,
  QaCandidateMotion,
} from '@/features/tracking/utils/qaSessionCapture';

const M_PER_DEG = 111320;
const REFERENCE_KINDS = ['rechts', 'links', 'spitz_rechts', 'spitz_links', 'unbekannt'] as const;

function projectReferenceMarks(value: unknown): import('./qaSessionCapture').QaReferenceMark[] {
  if (!Array.isArray(value) || value.length > 256) throw new Error('Ungültige QA-Referenzmarkierungen');
  return value.map((item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Ungültige QA-Referenzmarkierung');
    const entry = item as Record<string, unknown>;
    if (typeof entry.tMs !== 'number' || !Number.isFinite(entry.tMs) || Math.abs(entry.tMs) >= 1e8 ||
        typeof entry.kind !== 'string' || !REFERENCE_KINDS.includes(entry.kind as typeof REFERENCE_KINDS[number])) {
      throw new Error('Ungültige QA-Referenzmarkierung');
    }
    return { tMs: entry.tMs, kind: entry.kind as typeof REFERENCE_KINDS[number] };
  });
}

/** Rohpunkt, wie ihn `local_track_points` liefert. */
export interface RawLayPoint {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  /** ISO-String oder ms. */
  timestamp: string | number;
}

/** Rohmarker, wie ihn `local_track_markers` liefert. */
export interface RawTrackMarker {
  /** Lokale Marker-ID — verbindet den Marker mit seinem QA-Mitschnitt. */
  local_id?: string | null;
  marker_type: string;
  angle_kind?: string | null;
  material?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  distance_from_start?: number | null;
  created_at?: string | number | null;
}

export interface AnonPoint {
  /** Meter östlich des ersten Punkts. */
  x: number;
  /** Meter nördlich des ersten Punkts. */
  y: number;
  accuracy: number | null;
  /** Millisekunden seit dem ersten Punkt. */
  tMs: number;
}

export interface AnonMarker {
  type: string;
  angleKind: string | null;
  material: string | null;
  x: number | null;
  y: number | null;
  atM: number | null;
  tMs: number | null;
  /**
   * Woher der Marker stammt. Ohne diese Angabe ist `atM` nicht interpretierbar:
   * AUTO-Winkel und Stop-Flush zählen auf dem DETEKTOR-Pfad, BUILD40 und
   * manuelle Marker auf der aufgezeichneten LINIE — zwei verschiedene
   * Massstäbe in derselben Spalte. `unknown` = Session ohne QA-Mitschnitt.
   */
  source: QaMarkerSource;
  scale: QaDistanceScale;
  /** Index im Detektor-Puffer; verbindet den Marker mit seiner Diagnose. */
  apexIndex: number | null;
}

/** Schema v1 — historische Exporte bleiben lesbar. */
export interface QaTrackExportV1 {
  schemaVersion: 1;
  sessionId: string;
  pointType: 'lay';
  pointCount: number;
  durationMs: number;
  totalDistanceM: number;
  samplingIntervalMs: number | null;
  accuracy: { min: number | null; median: number | null; max: number | null };
  markerTypes: string[];
  points: AnonPoint[];
  markers: AnonMarker[];
}

export interface QaTrackExport {
  schemaVersion: 2;
  /**
   * QA-Nebenversion. 0/fehlend = v2.0 (ohne Motion), 1 = v2.1.
   * Bewusst getrennt von `schemaVersion`, damit bestehende v2.0-Leser
   * unverändert funktionieren.
   */
  schemaMinor?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 15 | 16 | 17 | 18;
  /** Gehashte Session-ID — nicht auf die echte zurückführbar. */
  sessionId: string;
  pointType: 'lay';
  pointCount: number;
  durationMs: number;
  /** Weiterhin die Länge der AUFGEZEICHNETEN LINIE — identisch zu v1. */
  totalDistanceM: number;
  /** Medianer zeitlicher Abstand aufeinanderfolgender Punkte (ms). */
  samplingIntervalMs: number | null;
  accuracy: { min: number | null; median: number | null; max: number | null };
  markerTypes: string[];
  /** Die persistierte Linie — unverändert gegenüber v1. */
  points: AnonPoint[];
  markers: AnonMarker[];

  // ── v2: alles, was zur Reproduktion eines Feldlaufs fehlte ──────────────
  /** false = Session ohne QA-Mitschnitt (QA-Modus war aus oder Altbestand). */
  qaCaptureAvailable: boolean;
  referenceMarks?: import('./qaSessionCapture').QaReferenceMark[];
  referenceMarksTruncated?: boolean;
  /**
   * Je Pipeline EINE benannte Zahl. Nie wieder „die Distanz":
   *   rawPathM       ungeglättet, alle eingegangenen Fixe
   *   detectorPathM  EMA 0,7 / Gate 0,5 m  ← Massstab der AUTO-Winkel
   *   recordedLineM  EMA 0,4 / Gate 2,0 m  ← entspricht totalDistanceM
   *   storeDistanceM was die App während der Aufnahme angezeigt hat
   */
  distances: {
    rawPathM: number | null;
    detectorPathM: number | null;
    recordedLineM: number | null;
    storeDistanceM: number | null;
  };
  counts: {
    rawFixes: number | null;
    acceptedFixes: number | null;
    rejectedFixes: number | null;
    detectorPoints: number | null;
    linePoints: number | null;
    /** Punkte, die tatsächlich in der Datenbank gelandet sind. */
    persistedPoints: number;
  };
  rawArchive?: import('../storage/gpsCapture').GpsCaptureSnapshot | null;
  rawFixes: QaCapturePoint[];
  detectorPoints: QaCapturePoint[];
  linePoints: QaCapturePoint[];
  /**
   * FINISH RECONSTRUCTED — beim Stop neu berechnet, OHNE Motion. Nicht mit
   * der Live-Entscheidung verwechseln (siehe candidateMotionEvidence).
   */
  autoDiagnostics: QaAutoDiagnostic[];
  reconstructionScope?: QaSessionCapture['reconstructionScope'];

  // ── QA v2.1 ─────────────────────────────────────────────────────────────
  /**
   * LIVE RECORDED + DERIVED. Was zum Zeitpunkt jedes bewerteten Kandidaten
   * tatsächlich an Motion-Evidenz vorlag — inklusive der Rohsamples, damit
   * jedes Auswertefenster nachrechenbar bleibt.
   *
   * Leeres Array = QA-Modus lief, aber Motion war nicht aktiv.
   * `undefined`  = Mitschnitt stammt aus v2.0, Motion wurde nie erfasst.
   * Beides ist NICHT dasselbe wie „Motion sah keine Drehung".
   */
  motionTimeline?: import('./qaSessionCapture').QaMotionTimeline;
  candidateMotionEvidence?: QaCandidateMotion[];
  motionCaptureDiagnostics?: QaSessionCapture['motionCaptureDiagnostics'];
  /** true, wenn Core Motion während der Aufnahme überhaupt lief. */
  motionCaptureAvailable: boolean;

  // ── QA v2.2 (schemaMinor 2) ─────────────────────────────────────────────
  /** Turn-Fusion je Ecke: Quelle, Richtung/Schärfe getrennt, Geometrie-Qualität, Motion. */
  turnFusion?: QaTurnFusion[];
  /** Gerichtete Drehungen ohne GPS-Ecke — protokolliert, nie persistiert. */
  imuOnlyEvents?: QaImuOnlyEvent[];

  // ── QA v2.3 (schemaMinor 3) ─────────────────────────────────────────────
  /**
   * Diagnose der ABSUCHE zu dieser Fährte (Ströme raw/filtered/display/run/replay,
   * Cursor-Samples, Gegenstände, Ende, Replay-Parität). Rein beobachtend; nur
   * vorhanden, wenn die Absuche im QA-Modus lief. Relative Koordinaten (Ursprung =
   * erster gelegter Punkt) und relative Zeit.
   */
  searchDiagnostics?: QaSearchDiagnostics;
  startupDiagnostics?: QaSessionCapture['startupDiagnostics'];
  startupMovementDiagnostics?: QaSessionCapture['startupMovementDiagnostics'];
  manualAngleGeometryDiagnostics?: QaSessionCapture['manualAngleGeometryDiagnostics'];
  voiceDiagnostics?: QaSessionCapture['voiceDiagnostics'];
  /** v2.10: exact-session background counters plus recording-time QA identity/observations. */
  backgroundLayDiagnostics?: BackgroundLayDiagnostics;
  backgroundLayDiagnosticsStatus?: 'available' | 'missing' | 'read_failed';
  recordingEvidence?: QaRecordingEvidence;
}

export function toMs(t: string | number | null | undefined): number {
  if (t == null) return 0;
  return typeof t === 'number' ? t : Date.parse(t);
}

/**
 * Kurzer, stabiler Hash — die echte Session-ID darf nicht in den Export.
 * Kein Krypto-Anspruch: es geht nur darum, zwei Exporte unterscheiden zu
 * können, ohne die Original-ID mitzugeben.
 */
export function hashSessionId(id: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `qa-${h.toString(16).padStart(8, '0')}`;
}

/**
 * Rohpunkte → anonymisierte lokale Meter. Der erste Punkt wird zum Ursprung;
 * Längengrade werden auf dessen Breitengrad skaliert (für Fährtendistanzen von
 * einigen Dutzend Metern exakt genug).
 */
export function anonymizePoints(raw: readonly RawLayPoint[]): AnonPoint[] {
  if (!raw.length) return [];
  const lat0 = raw[0].latitude, lng0 = raw[0].longitude;
  const t0 = toMs(raw[0].timestamp);
  const mPerLng = M_PER_DEG * Math.cos((lat0 * Math.PI) / 180);
  return raw.map(p => ({
    x: Math.round((p.longitude - lng0) * mPerLng * 1000) / 1000,
    y: Math.round((p.latitude - lat0) * M_PER_DEG * 1000) / 1000,
    accuracy: p.accuracy == null ? null : Math.round(p.accuracy * 100) / 100,
    tMs: toMs(p.timestamp) - t0,
  }));
}

/** Marker relativ zum selben Ursprung. */
export function anonymizeMarkers(
  raw: readonly RawTrackMarker[], first: RawLayPoint | undefined,
  meta?: readonly { markerId: string; source: QaMarkerSource; scale: QaDistanceScale; apexIndex: number | null }[],
): AnonMarker[] {
  if (!first) return [];
  const byId = new Map((meta ?? []).map(m => [m.markerId, m]));
  const lat0 = first.latitude, lng0 = first.longitude;
  const t0 = toMs(first.timestamp);
  const mPerLng = M_PER_DEG * Math.cos((lat0 * Math.PI) / 180);
  return raw.map(m => ({
    type: m.marker_type,
    angleKind: m.angle_kind ?? null,
    material: m.material ?? null,
    x: m.longitude == null ? null : Math.round((m.longitude - lng0) * mPerLng * 1000) / 1000,
    y: m.latitude == null ? null : Math.round((m.latitude - lat0) * M_PER_DEG * 1000) / 1000,
    atM: m.distance_from_start ?? null,
    tMs: m.created_at == null ? null : toMs(m.created_at) - t0,
    // Ohne Mitschnitt bleibt die Herkunft ehrlich `unknown` statt geraten.
    source: byId.get(m.local_id ?? '')?.source ?? 'unknown',
    scale: byId.get(m.local_id ?? '')?.scale ?? 'unknown',
    apexIndex: byId.get(m.local_id ?? '')?.apexIndex ?? null,
  }));
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * Baut den vollständigen Export. `points` MÜSSEN bereits auf
 * `point_type='lay'` gefiltert sein — Such-/Run-Punkte gehören nicht hinein
 * (siehe getLayTrackPointsBySession).
 */
export function buildQaTrackExport(
  sessionLocalId: string,
  points: readonly RawLayPoint[],
  markers: readonly RawTrackMarker[],
  capture?: QaSessionCapture | null,
  search?: QaSearchDiagnostics | null,
): QaTrackExport {
  const anon = anonymizePoints(points);
  let dist = 0;
  const gaps: number[] = [];
  for (let i = 1; i < anon.length; i++) {
    dist += Math.hypot(anon[i].x - anon[i - 1].x, anon[i].y - anon[i - 1].y);
    gaps.push(anon[i].tMs - anon[i - 1].tMs);
  }
  const accs = anon.map(p => p.accuracy).filter((a): a is number => a != null);
  const motion = capture?.candidateMotionEvidence;
  const captureSchemaMinor: 0 | 1 | 2 | 5 | 6 | 7 | 11 | 15 | 16 | 17 = capture?.rawFixes?.some(p => p.receivedMs !== undefined || p.processedMs !== undefined) || capture?.detectorPoints?.some(p => p.receivedMs !== undefined || p.processedMs !== undefined) ? 17 : capture?.referenceMarks ? 16 : capture?.motionTimeline ? 15 : capture?.motionCaptureDiagnostics ? 11 : capture?.startupDiagnostics?.pedometerSubscriptionStartedTSec !== undefined
    || capture?.startupDiagnostics?.motionFirstCallbackTSec !== undefined ? 7
    : capture?.startupMovementDiagnostics
    || capture?.startupDiagnostics?.movementConfirmationSource !== undefined ? 6
    : capture?.startupDiagnostics || capture?.manualAngleGeometryDiagnostics || capture?.voiceDiagnostics ? 5
    : capture?.turnFusion ? 2 : capture?.captureVersion === 2 ? 1 : 0;
  const searchSchemaMinor: 0 | 3 | 4 | 5 | 6 | 7 | 8 | 12 | 18 = !search ? 0
    : search.recordingContext ? 18
    // 12: Beobachtungsumfang des Ende-Ereignisses; unbekannte Anzahl bleibt null.
    : search.end?.eventObservation !== undefined ? 12
    // 8: additive Roh-Suchfix-Felder (accuracyM/accepted je Fix in geometry.raw); ältere Captures bleiben bei ihrer Stufe.
    : search.geometry?.raw?.some(p => p.accuracyM !== undefined) ? 8
    : search.endConfirmationDiagnostics?.finalObjectGraceStartedTSec !== undefined ? 7
    : search.approachFixDiagnostics || search.endConfirmationDiagnostics
      || search.replayInsertedForGapCount != null || search.replayUnfillableGapCount != null
      || search.objects?.some(o => o.status != null) ? 6
      : search.voiceDiagnostics || search.startApproachDiagnostics || search.endEligibilityDiagnostics || search.objectDwellDiagnostics ? 5
      : search.cursor.referenceGeometryLengthM == null ? 3 : 4;
  return {
    schemaVersion: 2,
    schemaMinor: captureSchemaMinor >= searchSchemaMinor ? captureSchemaMinor : searchSchemaMinor,
    sessionId: hashSessionId(sessionLocalId),
    pointType: 'lay',
    pointCount: anon.length,
    durationMs: anon.length ? anon[anon.length - 1].tMs : 0,
    totalDistanceM: Math.round(dist * 100) / 100,
    samplingIntervalMs: median(gaps),
    accuracy: {
      min: accs.length ? Math.min(...accs) : null,
      median: median(accs),
      max: accs.length ? Math.max(...accs) : null,
    },
    markerTypes: [...new Set(markers.map(m => m.marker_type))].sort(),
    points: anon,
    markers: anonymizeMarkers(markers, points[0], capture?.markers),

    qaCaptureAvailable: !!capture,
    ...(capture?.referenceMarks !== undefined ? { referenceMarks: projectReferenceMarks(capture.referenceMarks), referenceMarksTruncated: capture.referenceMarksTruncated === undefined ? false : validateReferenceTruncated(capture.referenceMarksTruncated) } : {}),
    distances: {
      rawPathM: capture?.distances.rawPathM ?? null,
      detectorPathM: capture?.distances.detectorPathM ?? null,
      // Ohne Mitschnitt ist die Linienlänge das Einzige, was bekannt ist.
      recordedLineM: capture?.distances.recordedLineM ?? Math.round(dist * 100) / 100,
      storeDistanceM: capture?.distances.storeDistanceM ?? null,
    },
    counts: {
      rawFixes: capture?.counts.rawFixes ?? null,
      acceptedFixes: capture?.counts.acceptedFixes ?? null,
      rejectedFixes: capture?.counts.rejectedFixes ?? null,
      detectorPoints: capture?.counts.detectorPoints ?? null,
      linePoints: capture?.counts.linePoints ?? null,
      persistedPoints: anon.length,
    },
    rawArchive: capture?.rawArchive,
    rawFixes: capture?.rawFixes ?? [],
    detectorPoints: capture?.detectorPoints ?? [],
    linePoints: capture?.linePoints ?? [],
    autoDiagnostics: capture?.autoDiagnostics ?? [],
    reconstructionScope: capture?.reconstructionScope,
    ...(capture?.motionTimeline ? { motionTimeline: capture.motionTimeline } : {}),
    candidateMotionEvidence: motion,
    motionCaptureDiagnostics: capture?.motionCaptureDiagnostics,
    motionCaptureAvailable: !!motion && motion.length > 0,
    ...(capture?.turnFusion ? { turnFusion: capture.turnFusion } : {}),
    ...(capture?.imuOnlyEvents ? { imuOnlyEvents: capture.imuOnlyEvents } : {}),
    ...(search ? { searchDiagnostics: search } : {}),
    ...(capture?.startupDiagnostics ? { startupDiagnostics: capture.startupDiagnostics } : {}),
    ...(capture?.startupMovementDiagnostics ? { startupMovementDiagnostics: capture.startupMovementDiagnostics } : {}),
    ...(capture?.manualAngleGeometryDiagnostics ? { manualAngleGeometryDiagnostics: anonymizeManualAngleGeometry(capture.manualAngleGeometryDiagnostics) } : {}),
    ...(capture?.voiceDiagnostics ? { voiceDiagnostics: capture.voiceDiagnostics } : {}),
  };
}

/**
 * Der gespeicherte `markerKey` (Winkelart:Breite:Länge:Distanz) bleibt in der
 * App unverändert; im QA-Export wird er weggelassen, weil er die echte Position
 * enthält. Die Marker behalten ihre Reihenfolge, die Zuordnung bleibt per Index.
 */
function anonymizeManualAngleGeometry(
  d: NonNullable<QaSessionCapture['manualAngleGeometryDiagnostics']>,
): NonNullable<QaSessionCapture['manualAngleGeometryDiagnostics']> {
  return {
    ...d,
    markers: d.markers.map(m => {
      const { markerKey: _markerKey, ...rest } = m as typeof m & { markerKey?: unknown };
      return rest;
    }),
  };
}

/**
 * Dateiname für den Export. Mit `startedAtIso` (Sessionstart aus der lokalen
 * Sessionliste, Testmodus) wird lokales Datum + Uhrzeit eingebettet —
 * `anyvo-track-qa-2026-09-13-1028-qa-1a2b3c4d.json` — damit alte und neue
 * Exporte nicht mehr nur über den Hash unterscheidbar sind. Nur Ziffern und
 * Bindestriche (filesystem-safe). Der JSON-Inhalt bleibt unverändert
 * (weiterhin ohne absolute Zeitstempel); ohne/ungültigem Datum bleibt der
 * bisherige Name.
 */
export function qaExportFileName(e: QaTrackExport, startedAtIso?: string | null): string {
  const stamp = fileNameStamp(startedAtIso);
  return stamp ? `anyvo-track-qa-${stamp}-${e.sessionId}.json` : `anyvo-track-qa-${e.sessionId}.json`;
}

/** `YYYY-MM-DD-HHMM` in lokaler Zeit; null bei fehlendem/ungültigem Datum. */
export function fileNameStamp(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const p2 = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}`;
}

export function serializeQaTrackExport(e: QaTrackExport): string {
  return JSON.stringify(e, null, 2);
}

/**
 * Sicherheitsnetz: prüft eine fertige Exportstruktur darauf, dass sie weder
 * Geokoordinaten noch absolute Zeitstempel enthält. Wird vor dem Teilen
 * aufgerufen — lieber gar kein Export als ein Standortleck.
 */
function validateReferenceTruncated(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('Ungültiger QA-Referenzstatus');
  return value;
}

export function assertNoAbsoluteData(e: QaTrackExport): void {
  if (e.referenceMarks !== undefined) {
    projectReferenceMarks(e.referenceMarks);
    for (const mark of e.referenceMarks) {
      if (Object.keys(mark).sort().join(',') !== 'kind,tMs') throw new Error('Ungültige QA-Referenzfelder');
    }
  }
  if (e.referenceMarksTruncated !== undefined) validateReferenceTruncated(e.referenceMarksTruncated);
  if (e.recordingEvidence) assertQaRecordingEvidence(e.recordingEvidence);
  if (e.backgroundLayDiagnostics) {
    const visit = (value: unknown): void => {
      if (typeof value === 'number' && (!Number.isFinite(value) || Math.abs(value) >= 1e8))
        throw new Error('QA-Export enthält ungültige Hintergrund-Diagnosezeiten/Zähler.');
      if (typeof value === 'string' && /\d{4}-\d{2}-\d{2}|@|[0-9a-f]{8}-[0-9a-f]{4}-/i.test(value))
        throw new Error('QA-Export enthält unerlaubte Hintergrund-Diagnosedaten.');
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') Object.entries(value).forEach(([key, item]) => { visit(key); visit(item); });
    };
    visit(e.backgroundLayDiagnostics);
  }
  if (e.manualAngleGeometryDiagnostics?.markers.some(m => 'markerKey' in m))
    throw new Error('QA-Export enthält einen Marker-Schlüssel mit absoluter Position.');
  const json = JSON.stringify(e);
  for (const forbidden of ['latitude', 'longitude', 'lat"', 'lng"', '"markerKey"']) {
    if (json.includes(forbidden)) throw new Error(`QA-Export enthält unerlaubtes Feld: ${forbidden}`);
  }
  // Absolute Unix-Zeitstempel (ms) wären >= 1e12; relative Zeiten einer Fährte
  // bleiben weit darunter.
  for (const list of [e.points, e.rawFixes, e.detectorPoints, e.linePoints]) {
    for (const p of list) {
      if (Math.abs(p.tMs) >= 1e12) throw new Error('QA-Export enthält einen absoluten Zeitstempel.');
    }
  }
  for (const p of [...e.rawFixes, ...e.detectorPoints, ...e.linePoints]) {
    for (const value of [p.receivedMs, p.processedMs]) {
      if (value != null && (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) >= 1e8)) throw new Error('Ungültige relative GPS-Zeit.');
    }
    if (p.deliverySource !== undefined && !['foreground', 'background', 'unknown'].includes(p.deliverySource)) throw new Error('Ungültige GPS-Zustellquelle.');
  }
  for (const d of e.autoDiagnostics) {
    if (d.tMs != null && Math.abs(d.tMs) >= 1e12) throw new Error('QA-Export enthält einen absoluten Zeitstempel.');
  }
  // QA v2.1: alle Motion-Zeiten sind relativ — weder Kandidatenzeit noch
  // Sample-Zeit darf je absolut werden.
  for (const m of e.candidateMotionEvidence ?? []) {
    for (const v of [m.firstObservedMs, m.lastObservedMs, m.strongestObservedMs, m.evaluatedAtMs, m.windowStartMs, m.windowEndMs, m.firstSampleAgeMs, m.lastSampleAgeMs]) {
      if (v != null && (!Number.isFinite(v) || Math.abs(v) >= 1e12)) throw new Error('QA-Export enthält einen absoluten Motion-Zeitstempel.');
    }
    for (const sm of m.samples) {
      if (!Number.isFinite(sm.dtMs) || Math.abs(sm.dtMs) >= 1e12) throw new Error('QA-Export enthält einen absoluten Motion-Zeitstempel.');
    }
  }
  if (e.motionTimeline) {
    const timeline = e.motionTimeline;
    if (timeline.version !== 1 || timeline.limit !== 4096 || timeline.timeBasis !== 'relative_to_first_recorded_fix'
      || !Array.isArray(timeline.samples) || timeline.samples.length > timeline.limit
      || !Number.isInteger(timeline.observed) || !Number.isInteger(timeline.omitted) || timeline.omitted < 0
      || timeline.observed !== timeline.samples.length + timeline.omitted) throw new Error('Invalid motion timeline');
    const allowed = ['tMs','receivedMs','headingDelta','rotationMagnitude','accelerationMagnitude','stepDelta','cadence','movementState'];
    for (const sample of timeline.samples) {
      if (Object.keys(sample).some(k => !allowed.includes(k))) throw new Error('Unexpected motion timeline field');
      for (const value of [sample.tMs, sample.receivedMs, sample.headingDelta, sample.rotationMagnitude, sample.accelerationMagnitude, sample.stepDelta, sample.cadence]) {
        if (value != null && (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) >= 1e8)) throw new Error('Invalid motion timeline value');
      }
    }
  }
  for (const m of e.markers) {
    if (m.tMs != null && Math.abs(m.tMs) >= 1e12) throw new Error('QA-Export enthält einen absoluten Marker-Zeitstempel.');
  }
  // QA v2.2: Turn-Fusion und IMU-only-Ereignisse tragen nur relative Zeiten.
  for (const t of e.turnFusion ?? []) {
    if (t.tMs != null && Math.abs(t.tMs) >= 1e12) throw new Error('QA-Export enthält einen absoluten Fusions-Zeitstempel.');
  }
  // QA v2.3: Search-Diagnose — nur relative Zeit (Sekunden seit Suchstart) und relative
  // Meter. Absolute Unix-Sekunden wären ≥ 1e9.
  const sd = e.searchDiagnostics;
  if (sd) {
    if (sd.recordingContext !== undefined) assertRecordingProvenance(sd.recordingContext);
    const secs: (number | null | undefined)[] = [
      sd.end.manualStopTSec, sd.end.eventFired?.tSec,
      ...sd.cursor.samples.map(c => c.tSec),
      ...sd.geometry.run.map(p => p.tSec), ...sd.geometry.replay.map(p => p.tSec),
      ...sd.geometry.raw.map(p => p.tSec), ...sd.geometry.filtered.map(p => p.tSec),
      sd.maxRunGapSec, sd.maxReplayGapSec,
      ...((sd.voiceDiagnostics?.events ?? []).flatMap(v => [v.triggerTSec, v.queuedTSec, v.spokenTSec])),
      sd.startApproachDiagnostics?.firstStableFixTSec, sd.startApproachDiagnostics?.armedTSec,
      sd.startApproachDiagnostics?.startZoneEnteredTSec, sd.startApproachDiagnostics?.voiceTriggerTSec,
      sd.startApproachDiagnostics?.voiceQueuedTSec, sd.startApproachDiagnostics?.voiceSpokenTSec,
      sd.startApproachDiagnostics?.departedStartTSec, sd.startApproachDiagnostics?.searchStartedTSec,
      ...((sd.approachFixDiagnostics?.samples ?? []).map(v => v.tSec)),
      sd.endConfirmationDiagnostics?.candidateStartedTSec, sd.endConfirmationDiagnostics?.confirmationTSec,
      ...((sd.endEligibilityDiagnostics?.samples ?? []).flatMap(v => [v.tSec, v.eventFiredTSec])),
      ...((sd.objectDwellDiagnostics?.candidates ?? []).flatMap(v => [v.dwellStartedTSec, v.dwellDurationSec])),
    ];
    for (const v of secs) if (v != null && Math.abs(v) >= 1e8) throw new Error('QA-Export enthält einen absoluten Search-Zeitstempel.');
    const coords = [...sd.geometry.run, ...sd.geometry.replay, ...sd.geometry.raw, ...sd.geometry.filtered, ...sd.cursor.samples];
    for (const c of coords) if (Math.abs(c.x) >= 1e6 || Math.abs(c.y) >= 1e6) throw new Error('QA-Export enthält absolute Search-Koordinaten.');
  }
  const startup = e.startupDiagnostics;
  if (startup) for (const [key, value] of Object.entries(startup)) {
    if (typeof value === 'number' && Math.abs(value) >= (key === 'startupDelayMs' ? 1e11 : 1e8))
      throw new Error('QA-Export enthält einen absoluten Startup-Zeitstempel.');
  }
  const movement = e.startupMovementDiagnostics;
  if (movement) {
    for (const t of [movement.confirmationTSec, ...movement.samples.map(s => s.tSec)])
      if (t != null && (!Number.isFinite(t) || Math.abs(t) >= 1e8))
        throw new Error('QA-Export enthält einen absoluten Startup-Movement-Zeitstempel.');
  }
  for (const v of e.voiceDiagnostics?.events ?? []) {
    if ([v.triggerTSec, v.queuedTSec, v.spokenTSec].some(t => t != null && Math.abs(t) >= 1e8))
      throw new Error('QA-Export enthält einen absoluten Voice-Zeitstempel.');
  }
  for (const v of e.imuOnlyEvents ?? []) {
    if (Math.abs(v.tMs) >= 1e12) throw new Error('QA-Export enthält einen absoluten IMU-Zeitstempel.');
  }
  // Der erste Punkt MUSS der Ursprung sein.
  if (e.points.length && (e.points[0].x !== 0 || e.points[0].y !== 0 || e.points[0].tMs !== 0)) {
    throw new Error('QA-Export ist nicht auf den ersten Punkt normiert.');
  }
}
