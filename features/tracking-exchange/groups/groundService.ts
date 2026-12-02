import * as Crypto from 'expo-crypto';
import { GroupApiError, type createGroupRpcClient } from './groupRpc';
import { id, number, record, text, values } from './groupModels';

// Fährtengelände-Planer: Fläche und Felder einer Vereinsprüfung.
// Server: supabase/migrations/20261203120000_training_group_exam_grounds.sql (training_group_exam_ground_v1).
// Gespeichert werden Flächen und höchstens eine geplante Skizze, nie eine aufgezeichnete Fährte.
type Client = ReturnType<typeof createGroupRpcClient>;

export interface GeoPoint { lat: number; lng: number }
/** Geplante Fährtenskizze (Vorschlag); sehen nur Leitung und Leger:in. */
export interface GroundSketch { points: GeoPoint[]; articles: GeoPoint[] }
export interface GroundField {
  fieldId: string; label: string; polygon: GeoPoint[];
  entryId: string | null; layerUserId: string | null;
  /** «HH:MM»; nur Leitung und Leger:in sehen die Legezeit. */
  layAt: string | null; searchAt: string | null; note: string | null; start: GeoPoint | null;
  sketch?: GroundSketch | null;
  soil?: GroundSoil | null; growth?: GroundGrowth | null; slope?: GroundSlope | null;
}
export const GROUND_SOILS = ['meadow', 'field', 'stubble', 'forest', 'mixed'] as const;
export const GROUND_GROWTHS = ['short', 'medium', 'high'] as const;
export const GROUND_SLOPES = ['flat', 'gentle', 'steep'] as const;
export const BARRIER_KINDS = ['path', 'ditch', 'fence', 'road', 'other'] as const;
export type GroundSoil = typeof GROUND_SOILS[number];
export type GroundGrowth = typeof GROUND_GROWTHS[number];
export type GroundSlope = typeof GROUND_SLOPES[number];
export type BarrierKind = typeof BARRIER_KINDS[number];
export interface GroundBarrier { kind: BarrierKind; points: GeoPoint[] }
/** Geländeangaben der Leitung; Hundeführer:innen bekommen sie nicht (null). */
export interface GroundTerrain { barriers: GroundBarrier[]; access: GeoPoint | null; windFrom: number | null; firstLeg: 'with' | 'against' | null }
export const EMPTY_TERRAIN: GroundTerrain = Object.freeze({ barriers: [], access: null, windFrom: null, firstLeg: null }) as GroundTerrain;
export interface ExamGround { examId: string; outline: GeoPoint[] | null; permissionOk: boolean | null; terrain: GroundTerrain | null; updatedAtMs: number; fields: GroundField[] }
export interface GroundInput { outline: GeoPoint[]; fields: GroundField[]; permissionOk: boolean; terrain?: GroundTerrain }

export const GROUND_LIMITS = Object.freeze({ outline: 60, fields: 60, fieldPoints: 40, label: 20, note: 200, sketchPoints: 40, sketchArticles: 10, barriers: 20, barrierPoints: 30 });
const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const bad = (): never => { throw new GroupApiError('GROUP_INVALID_RESPONSE'); };
const nullable = <T>(v: unknown, parse: (x: unknown) => T): T | null => (v === null || v === undefined ? null : parse(v));

export function parsePoint(value: unknown): GeoPoint {
  const r = record(value);
  const lat = number(r.lat), lng = number(r.lng);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) bad();
  return { lat, lng };
}
const time = (v: unknown) => { const s = text(v, 5); return TIME.test(s) ? s : bad(); };

const oneOf = <T extends string>(v: unknown, list: readonly T[]): T => ((list as readonly string[]).includes(v as string) ? v as T : bad());

export function parseTerrain(value: unknown): GroundTerrain {
  const r = record(value);
  const windFrom = nullable(r.windFrom, number);
  if (windFrom != null && (!Number.isInteger(windFrom) || windFrom < 0 || windFrom > 315 || windFrom % 45 !== 0)) bad();
  return {
    barriers: values(r.barriers ?? [], b => {
      const x = record(b);
      const points = values(x.points, parsePoint, GROUND_LIMITS.barrierPoints);
      if (points.length < 2) bad();
      return { kind: oneOf(x.kind, BARRIER_KINDS), points };
    }, GROUND_LIMITS.barriers),
    access: nullable(r.access, parsePoint), windFrom, firstLeg: nullable(r.firstLeg, v => oneOf(v, ['with', 'against'] as const)),
  };
}

export function parseSketch(value: unknown): GroundSketch {
  const r = record(value);
  const points = values(r.points, parsePoint, GROUND_LIMITS.sketchPoints);
  if (points.length < 2) bad();
  return { points, articles: values(r.articles ?? [], parsePoint, GROUND_LIMITS.sketchArticles) };
}

export function parseField(value: unknown): GroundField {
  const r = record(value);
  const polygon = values(r.polygon, parsePoint, GROUND_LIMITS.fieldPoints);
  if (polygon.length < 3) bad();
  return {
    fieldId: id(r.fieldId), label: text(r.label, GROUND_LIMITS.label), polygon,
    entryId: nullable(r.entryId, id), layerUserId: nullable(r.layerUserId, id),
    layAt: nullable(r.layAt, time), searchAt: nullable(r.searchAt, time),
    note: nullable(r.note, v => text(v, GROUND_LIMITS.note)), start: nullable(r.start, parsePoint),
    sketch: nullable(r.sketch, parseSketch),
    soil: nullable(r.soil, v => oneOf(v, GROUND_SOILS)), growth: nullable(r.growth, v => oneOf(v, GROUND_GROWTHS)),
    slope: nullable(r.slope, v => oneOf(v, GROUND_SLOPES)),
  };
}

export function parseGround(value: unknown): ExamGround {
  const r = record(value);
  const outline = nullable(r.outline, v => values(v, parsePoint, GROUND_LIMITS.outline));
  const fields = values(r.fields, parseField, GROUND_LIMITS.fields);
  if (new Set(fields.map(f => f.fieldId)).size !== fields.length) bad();
  return { examId: id(r.examId), outline, terrain: nullable(r.terrain, parseTerrain), permissionOk: r.permissionOk === null || r.permissionOk === undefined ? null : r.permissionOk === true,
    updatedAtMs: number(r.updatedAtMs), fields };
}

const round7 = (n: number) => Math.round(n * 1e7) / 1e7;
const pt = (p: GeoPoint) => ({ lat: round7(p.lat), lng: round7(p.lng) });
export function groundFields(input: GroundInput) {
  return {
    outline: input.outline.map(pt), permissionOk: input.permissionOk,
    ...(input.terrain ? { terrain: terrainFields(input.terrain) } : {}),
    fields: input.fields.map(f => ({
      fieldId: f.fieldId, label: f.label.trim() || '?', polygon: f.polygon.map(pt),
      ...(f.entryId ? { entryId: f.entryId } : {}), ...(f.layerUserId ? { layerUserId: f.layerUserId } : {}),
      ...(f.layAt ? { layAt: f.layAt } : {}), ...(f.searchAt ? { searchAt: f.searchAt } : {}),
      ...(f.note?.trim() ? { note: f.note.trim() } : {}), ...(f.start ? { start: pt(f.start) } : {}),
      ...(f.soil ? { soil: f.soil } : {}), ...(f.growth ? { growth: f.growth } : {}), ...(f.slope ? { slope: f.slope } : {}),
      ...(f.sketch ? { sketch: { points: f.sketch.points.map(pt), articles: f.sketch.articles.map(pt) } } : {}),
    })),
  };
}

function terrainFields(t: GroundTerrain) {
  return {
    ...(t.barriers.length ? { barriers: t.barriers.map(b => ({ kind: b.kind, points: b.points.map(pt) })) } : {}),
    ...(t.access ? { access: pt(t.access) } : {}), ...(t.windFrom != null ? { windFrom: t.windFrom } : {}),
    ...(t.firstLeg ? { firstLeg: t.firstLeg } : {}),
  };
}

export const newFieldId = () => Crypto.randomUUID();

export function createGroupGroundService(client: Client, userId: string) {
  const call = (action: string, request: Record<string, unknown>) => client.call(userId, 'training_group_exam_ground_v1', action, request);
  const read = (data: Record<string, unknown>, examId: string) => {
    if (data.examId !== examId) bad();
    const ground = nullable(data.ground, parseGround);
    if (ground && ground.examId !== examId) bad();
    return { ground, canPlan: data.canPlan === true };
  };
  return {
    async get(examId: string) { return read(await call('get', { examId }), examId); },
    /** baseUpdatedAtMs = Stand, auf dem geplant wurde (null beim ersten Speichern). Anderer Stand → GROUP_CONFLICT. */
    async save(examId: string, input: GroundInput, baseUpdatedAtMs: number | null) {
      return read(await call('save', { examId, ...groundFields(input), ...(baseUpdatedAtMs != null ? { baseUpdatedAtMs } : {}) }), examId);
    },
  };
}
export type GroupGroundService = ReturnType<typeof createGroupGroundService>;
