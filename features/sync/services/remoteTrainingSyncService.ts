import { assertOrdinaryTrainingSyncAllowed } from '@/features/tracking-transfer/syncGuard';
import { supabase } from '@/lib/supabase';
import { uploadImage, uploadVideo, uploadAudio } from '@/services/mediaService';
import { validSessionRating } from '@/features/tracking/utils/sessionRating';
import { humidityPercent } from '@/features/tracking/utils/humidityPercent';
import type { LocalTrainingSession, LocalTrackPoint, LocalTrackMarker, LocalMediaFile } from '@/features/sync/types/sync';
import { localDayKey } from '@/features/dogs/dateInput';

export interface RemoteResult<T> { data: T | null; error: string | null }
function fail<T>(scope: string, e: unknown): RemoteResult<T> {
  const msg = (e as { message?: string })?.message ?? String(e);
  console.error(`[remoteSync:${scope}]`, e);   // technische Details NUR ins Log
  return { data: null, error: msg };
}

const parseArr = (s: string | null): string[] | null => { if (!s) return null; try { return JSON.parse(s); } catch { return null; } };

// ── Training Session ──────────────────────────────────────────
// Idempotent: die lokale local_id IST die training_sessions.id (clientseitige UUID);
// upsert(onConflict:'id') → Retry aktualisiert dieselbe Zeile, erzeugt keine zweite
// Fährte. NOT-NULL-Pflichtfelder (owner_id/dog_id/category/training_type/session_date)
// werden vollständig gesetzt; Summary/Segmente kommen aus payload_json (P-SAVE1-Finalize).
export async function createRemoteTrainingSession(local: LocalTrainingSession): Promise<RemoteResult<{ id: string }>> {
  try {
    const summary = ((): Record<string, any> => {
      try { return local.payload_json ? JSON.parse(local.payload_json) : {}; } catch { return {}; }
    })();
    assertOrdinaryTrainingSyncAllowed(local);
    const { data, error } = await supabase.from('training_sessions').upsert({
      id: local.local_id,   // clientseitige UUID = training_sessions.id
      owner_id: local.user_id, dog_id: local.dog_id, type: local.type ?? 'track',
      category: local.category ?? 'IGP', training_type: 'privat', status: local.status ?? 'completed',
      // rating = allgemeines 1–5-Rating (Check-Constraint). Der Fährten-Score (0–100)
      // gehört NICHT hierher, sondern in track_data.score (s. u.) → sonst PGRST 23514.
      title: local.title ?? 'Fährte', notes: local.notes, rating: validSessionRating(local.score),
      session_date: localDayKey(local.started_at ?? local.created_at) ?? (local.started_at ?? local.created_at).slice(0, 10),
      started_at: local.started_at, ended_at: local.ended_at, duration_seconds: local.duration_seconds,
      laying_duration_seconds: local.duration_seconds,
      location_name: local.location_name, latitude: local.latitude, longitude: local.longitude,
      temperature: local.temperature, weather_condition: local.weather_condition,
      wind_speed: local.wind_speed, humidity: humidityPercent(local.humidity),
      surface_types: parseArr(local.surface_types), terrain_conditions: parseArr(local.terrain_conditions),
      distance_meters:     summary.distanceMeters ?? null,
      articles_total:      summary.articlesTotal ?? null,
      corners_total:       summary.cornersTotal ?? null,
      gps_quality_average: summary.gpsQualityAverage ?? null,
      // Absuche-Ergebnis (RUN-SAVE2): Session-Felder + track_data.run (ohne run_points,
      // die liegen kanonisch in track_runs). Kein Schema-Change, keine erfundenen Werte.
      ...(summary.run ? {
        status:                   'completed',
        search_duration_seconds:  summary.run.duration_seconds ?? null,
        average_deviation_meters: summary.run.average_deviation_meters ?? null,
        articles_found:           summary.run.articles_found ?? null,
      } : {}),
      // Mantrailing (Spec 02): Angaben nur bei type = 'mantrail' übernehmen; IGP-Fährten unverändert.
      // Zughundesport: ebenso nur bei type = 'zughund' (track_data.zughund).
      // Agility: ebenso nur bei type = 'agility' (track_data.agility, Läufe mit Zeiten/Fehlern).
      // Obedience/Mondioring: nur bei gleichem type (track_data.obedience bzw. .mondioring, Bewertungen je Übung).
      ...((summary.manualAngleGeometry || summary.layContinuity || summary.segments || summary.run || summary.legs || summary.score != null || summary.evaluated_at || summary.groupTrack || (local.type === 'mantrail' && summary.mantrail) || (local.type === 'zughund' && summary.zughund) || (local.type === 'gassi' && summary.gassi) || (local.type === 'agility' && summary.agility) || (local.type === 'obedience' && summary.obedience) || (local.type === 'mondioring' && summary.mondioring)) ? { track_data: {
        ...(local.type === 'mantrail' && summary.mantrail ? { mantrail: summary.mantrail } : {}),
        ...(local.type === 'zughund' && summary.zughund ? { zughund: summary.zughund } : {}),
        // Gassi-Modus: Spaziergang (Route ohne Heimzone, Pipi/Kot, Hunde) nur bei type = 'gassi'.
        ...(local.type === 'gassi' && summary.gassi ? { gassi: summary.gassi } : {}),
        ...(local.type === 'agility' && summary.agility ? { agility: summary.agility } : {}),
        ...(local.type === 'obedience' && summary.obedience ? { obedience: summary.obedience } : {}),
        ...(local.type === 'mondioring' && summary.mondioring ? { mondioring: summary.mondioring } : {}),
        // Übernommene Gruppenfährte (fremd gelegt): Markierung mitnehmen, damit Teilen und Export die gelegte
        // Linie auch nach dem Laden vom Server weglassen (foreignLaidLine.ts). Rein additiv; ältere Zeilen bleiben lesbar.
        ...(summary.groupTrack ? { groupTrack: summary.groupTrack } : {}),
        ...(summary.manualAngleGeometry ? { manualAngleGeometry: summary.manualAngleGeometry } : {}),
        ...(summary.segments ? { segments: summary.segments } : {}),
        ...(summary.layContinuity ? { layContinuity: summary.layContinuity } : {}),
        ...(summary.run ? { run: runSummaryForTrackData(summary.run) } : {}),
        ...(summary.legs ? { legs: summary.legs } : {}),
        ...(summary.score != null ? { score: summary.score } : {}),
        ...(summary.evaluated_at ? { evaluated_at: summary.evaluated_at } : {}),
      } } : {}),
    }, { onConflict: 'id' }).select('id').single();
    if (error) return fail('createSession', error);
    return { data: data as { id: string }, error: null };
  } catch (e) { return fail('createSession', e); }
}

// Run-Zusammenfassung für training_sessions.track_data.run — ohne die grosse
// run_points-Liste (die liegt kanonisch in track_runs.run_points).
function runSummaryForTrackData(run: Record<string, any>): Record<string, any> {
  const { run_points: _omit, ...rest } = run;
  return rest;
}

// Absuche-Run idempotent: track_runs.id == runUuid → upsert(onConflict:'id') erzeugt
// keine zweite Run-Zeile (auch bei verlorener ACK / Retry). session_id verweist auf
// den bereits upserteten Parent (FK-Reihenfolge im syncEngine sichergestellt).
export async function upsertRemoteTrackRun(remoteSessionId: string, run: Record<string, any>): Promise<RemoteResult<null>> {
  try {
    const { error } = await supabase.from('track_runs').upsert({
      id:                       run.run_id,
      session_id:               remoteSessionId,
      started_at:               run.started_at ?? null,
      ended_at:                 run.ended_at ?? null,
      duration_seconds:         run.duration_seconds ?? null,
      distance_meters:          run.distance_meters ?? null,
      average_deviation_meters: run.average_deviation_meters ?? null,
      articles_found:           run.articles_found ?? null,
      run_points:               run.run_points ?? [],
    }, { onConflict: 'id' });
    if (error) return fail('upsertTrackRun', error);
    return { data: null, error: null };
  } catch (e) { return fail('upsertTrackRun', e); }
}

export async function updateRemoteTrainingSession(remoteId: string, patch: Record<string, any>): Promise<RemoteResult<null>> {
  try {
    const { error } = await supabase.from('training_sessions').update(patch).eq('id', remoteId);
    if (error) return fail('updateSession', error);
    return { data: null, error: null };
  } catch (e) { return fail('updateSession', e); }
}

export async function deleteRemoteTrainingSession(remoteId: string): Promise<RemoteResult<null>> {
  try {
    const { error } = await supabase.from('training_sessions').delete().eq('id', remoteId);
    if (error) return fail('deleteSession', error);
    return { data: null, error: null };
  } catch (e) { return fail('deleteSession', e); }
}

// ── Track Points / Markers (idempotenter Replace-by-session) ─────────────────
// Vor dem (Neu-)Einfügen die vorhandenen Remote-Zeilen dieser Session löschen →
// Retry (1×/2×/10×) ergibt remote immer exakt dieselben Trackdaten, keine Duplikate.
// RLS „owner via session" deckt DELETE owner-scoped ab (keine fremden Sessions).
export async function deleteRemoteLayTrackPoints(remoteSessionId: string): Promise<RemoteResult<null>> {
  try {
    const { error } = await supabase.from('track_points').delete()
      .eq('session_id', remoteSessionId).eq('point_type', 'lay');
    if (error) return fail('deleteLayPoints', error);
    return { data: null, error: null };
  } catch (e) { return fail('deleteLayPoints', e); }
}

export async function deleteRemoteTrackMarkers(remoteSessionId: string): Promise<RemoteResult<null>> {
  try {
    const { error } = await supabase.from('track_markers').delete().eq('session_id', remoteSessionId);
    if (error) return fail('deleteMarkers', error);
    return { data: null, error: null };
  } catch (e) { return fail('deleteMarkers', e); }
}

export async function createRemoteTrackPointsBatch(remoteSessionId: string, points: LocalTrackPoint[]): Promise<RemoteResult<null>> {
  try {
    for (let i = 0; i < points.length; i += 100) {
      const rows = points.slice(i, i + 100).map(p => ({
        session_id: remoteSessionId, latitude: p.latitude, longitude: p.longitude, accuracy: p.accuracy,
        altitude: p.altitude, speed: p.speed, heading: p.heading, timestamp: p.timestamp, point_type: p.point_type ?? 'lay',
      }));
      const { error } = await supabase.from('track_points').insert(rows);
      if (error) return fail('pointsBatch', error);
    }
    return { data: null, error: null };
  } catch (e) { return fail('pointsBatch', e); }
}

function markerRow(remoteSessionId: string, m: LocalTrackMarker) {
  return {
    session_id: remoteSessionId, marker_type: m.marker_type, material: m.material, angle_kind: m.angle_kind,
    latitude: m.latitude, longitude: m.longitude, accuracy: m.accuracy,
    distance_from_start: m.distance_from_start, note: m.note, audio_url: m.audio_remote_url, found: false,
  };
}

export async function createRemoteTrackMarkersBatch(remoteSessionId: string, markers: LocalTrackMarker[]): Promise<RemoteResult<null>> {
  try {
    if (markers.length === 0) return { data: null, error: null };
    const { error } = await supabase.from('track_markers').insert(markers.map(m => markerRow(remoteSessionId, m)));
    if (error) return fail('markersBatch', error);
    return { data: null, error: null };
  } catch (e) { return fail('markersBatch', e); }
}

// Einzel-Insert je Marker — Fallback, wenn der Batch verweigert wurde (ein
// einziger ungültiger Marker liess bisher den GANZEN Batch scheitern und riss
// den Run-Sync mit). Gültige Marker landen, ungültige werden namentlich gemeldet.
export async function createRemoteTrackMarkersIndividually(
  remoteSessionId: string, markers: LocalTrackMarker[],
): Promise<{ inserted: number; failed: { localId: string; error: string }[] }> {
  const failed: { localId: string; error: string }[] = [];
  let inserted = 0;
  for (const m of markers) {
    try {
      const { error } = await supabase.from('track_markers').insert(markerRow(remoteSessionId, m));
      if (error) failed.push({ localId: m.local_id, error: error.message ?? String(error) });
      else inserted++;
    } catch (e) { failed.push({ localId: m.local_id, error: e instanceof Error ? e.message : String(e) }); }
  }
  return { inserted, failed };
}

// ── Medien ───────────────────────────────────────────────────
export async function uploadRemoteMediaFile(local: LocalMediaFile): Promise<RemoteResult<{ url: string }>> {
  try {
    const up = local.file_type === 'photo' ? uploadImage : local.file_type === 'video' ? uploadVideo : uploadAudio;
    const { url } = await up(local.local_uri);
    return { data: { url }, error: null };
  } catch (e) { return fail('uploadMedia', e); }
}
