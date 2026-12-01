import * as Crypto from 'expo-crypto';
import { GroupApiError, type createGroupRpcClient } from './groupRpc';
import { id, number, record, text, values } from './groupModels';

// Fährtengelände-Planer: Fläche und Felder einer Vereinsprüfung.
// Server: supabase/migrations/20261203120000_training_group_exam_grounds.sql (training_group_exam_ground_v1).
// Es werden nur Flächen gespeichert, nie Fährtenlinien oder Gegenstände.
type Client = ReturnType<typeof createGroupRpcClient>;

export interface GeoPoint { lat: number; lng: number }
export interface GroundField {
  fieldId: string; label: string; polygon: GeoPoint[];
  entryId: string | null; layerUserId: string | null;
  /** «HH:MM»; nur Leitung und Leger:in sehen die Legezeit. */
  layAt: string | null; searchAt: string | null; note: string | null; start: GeoPoint | null;
}
export interface ExamGround { examId: string; outline: GeoPoint[] | null; permissionOk: boolean | null; updatedAtMs: number; fields: GroundField[] }
export interface GroundInput { outline: GeoPoint[]; fields: GroundField[]; permissionOk: boolean }

export const GROUND_LIMITS = Object.freeze({ outline: 60, fields: 60, fieldPoints: 40, label: 20, note: 200 });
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

export function parseField(value: unknown): GroundField {
  const r = record(value);
  const polygon = values(r.polygon, parsePoint, GROUND_LIMITS.fieldPoints);
  if (polygon.length < 3) bad();
  return {
    fieldId: id(r.fieldId), label: text(r.label, GROUND_LIMITS.label), polygon,
    entryId: nullable(r.entryId, id), layerUserId: nullable(r.layerUserId, id),
    layAt: nullable(r.layAt, time), searchAt: nullable(r.searchAt, time),
    note: nullable(r.note, v => text(v, GROUND_LIMITS.note)), start: nullable(r.start, parsePoint),
  };
}

export function parseGround(value: unknown): ExamGround {
  const r = record(value);
  const outline = nullable(r.outline, v => values(v, parsePoint, GROUND_LIMITS.outline));
  const fields = values(r.fields, parseField, GROUND_LIMITS.fields);
  if (new Set(fields.map(f => f.fieldId)).size !== fields.length) bad();
  return { examId: id(r.examId), outline, permissionOk: r.permissionOk === null || r.permissionOk === undefined ? null : r.permissionOk === true,
    updatedAtMs: number(r.updatedAtMs), fields };
}

const round7 = (n: number) => Math.round(n * 1e7) / 1e7;
const pt = (p: GeoPoint) => ({ lat: round7(p.lat), lng: round7(p.lng) });
export function groundFields(input: GroundInput) {
  return {
    outline: input.outline.map(pt), permissionOk: input.permissionOk,
    fields: input.fields.map(f => ({
      fieldId: f.fieldId, label: f.label.trim() || '?', polygon: f.polygon.map(pt),
      ...(f.entryId ? { entryId: f.entryId } : {}), ...(f.layerUserId ? { layerUserId: f.layerUserId } : {}),
      ...(f.layAt ? { layAt: f.layAt } : {}), ...(f.searchAt ? { searchAt: f.searchAt } : {}),
      ...(f.note?.trim() ? { note: f.note.trim() } : {}), ...(f.start ? { start: pt(f.start) } : {}),
    })),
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
