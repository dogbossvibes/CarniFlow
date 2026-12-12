import { supabase } from '@/lib/supabase';

// Gewichtsverlauf Teil 2 (12.12.2026): Wohlfühlbereich, erwartete Endgrösse und
// Körperzustand (BCS 1–9). Tabellen aus Migration 20261223120000_dog_weight_body.sql.
// Fehlt die Migration auf dem Server noch, gilt alles als «nicht verfügbar» und die
// App zeigt die neuen Bereiche einfach nicht an; bestehende Gewichtsdaten bleiben unberührt.

export type AdultSizeClass = 'xs' | 's' | 'm' | 'l' | 'xl' | 'xxl';
export const ADULT_SIZE_CLASSES: AdultSizeClass[] = ['xs', 's', 'm', 'l', 'xl', 'xxl'];

export type DogWeightSettings = {
  dog_id: string; owner_id: string;
  comfort_min_kg: number | null; comfort_max_kg: number | null;
  adult_size_class: AdultSizeClass | null; updated_at: string;
};

export type BodyConditionScore = {
  id: string; dog_id: string; owner_id: string;
  scored_on: string; score: number; note: string | null; created_at: string;
};

type DbError = { code?: string; message: string } | null;
const MISSING = new Set(['PGRST205', '42P01', 'PGRST204']);
export const isMissingTable = (error: DbError) => !!error && (MISSING.has(error.code ?? '') || /does not exist|schema cache/i.test(error.message));

function toNumber(value: unknown): number | null {
  const number = typeof value === 'string' ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : null;
}

export function normalizeSettings(row: Record<string, unknown> | null): DogWeightSettings | null {
  if (!row || typeof row.dog_id !== 'string') return null;
  const size = typeof row.adult_size_class === 'string' && (ADULT_SIZE_CLASSES as string[]).includes(row.adult_size_class) ? row.adult_size_class as AdultSizeClass : null;
  return {
    dog_id: row.dog_id, owner_id: String(row.owner_id ?? ''),
    comfort_min_kg: toNumber(row.comfort_min_kg), comfort_max_kg: toNumber(row.comfort_max_kg),
    adult_size_class: size, updated_at: String(row.updated_at ?? ''),
  };
}

export function normalizeScores(rows: Record<string, unknown>[] | null): BodyConditionScore[] {
  return (rows ?? []).flatMap(row => {
    const score = toNumber(row.score);
    if (typeof row.id !== 'string' || typeof row.scored_on !== 'string' || score === null || score < 1 || score > 9) return [];
    return [{ id: row.id, dog_id: String(row.dog_id ?? ''), owner_id: String(row.owner_id ?? ''), scored_on: row.scored_on, score: Math.round(score), note: typeof row.note === 'string' ? row.note : null, created_at: String(row.created_at ?? '') }];
  });
}

async function ownerId(): Promise<string> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Nicht eingeloggt');
  return user.id;
}

export type WeightBodyData = { available: boolean; settings: DogWeightSettings | null; scores: BodyConditionScore[] };

export async function loadWeightBody(dogId: string): Promise<WeightBodyData> {
  const [settings, scores] = await Promise.all([
    supabase.from('dog_weight_settings').select('*').eq('dog_id', dogId).maybeSingle(),
    supabase.from('dog_body_condition_scores').select('*').eq('dog_id', dogId).order('scored_on', { ascending: true }).order('created_at', { ascending: true }).limit(500),
  ]);
  if (isMissingTable(settings.error) || isMissingTable(scores.error)) return { available: false, settings: null, scores: [] };
  if (settings.error) throw new Error(settings.error.message);
  if (scores.error) throw new Error(scores.error.message);
  return { available: true, settings: normalizeSettings(settings.data as Record<string, unknown> | null), scores: normalizeScores(scores.data as Record<string, unknown>[] | null) };
}

export async function saveWeightSettings(dogId: string, input: { comfort_min_kg: number | null; comfort_max_kg: number | null; adult_size_class: AdultSizeClass | null }) {
  const owner_id = await ownerId();
  return supabase.from('dog_weight_settings')
    .upsert({ dog_id: dogId, owner_id, ...input, updated_at: new Date().toISOString() }, { onConflict: 'dog_id' })
    .select('*').single();
}

export async function createBodyConditionScore(dogId: string, input: { scored_on: string; score: number; note: string | null }) {
  const owner_id = await ownerId();
  return supabase.from('dog_body_condition_scores').insert({ dog_id: dogId, owner_id, ...input }).select('*').single();
}

export function updateBodyConditionScore(id: string, input: { scored_on: string; score: number; note: string | null }) {
  return supabase.from('dog_body_condition_scores').update(input).eq('id', id).select('*').single();
}

export function deleteBodyConditionScore(id: string) {
  return supabase.from('dog_body_condition_scores').delete().eq('id', id);
}

/** Trainingsminuten je Kalendertag (nur Trainings mit Dauer), für «Training pro Woche». Nur Besitzer:in. */
export async function loadTrainingMinutes(dogId: string, fromDate: string): Promise<{ date: string; minutes: number }[]> {
  const { data, error } = await supabase.from('training_sessions')
    .select('session_date, duration_minutes').eq('dog_id', dogId).gte('session_date', fromDate).not('duration_minutes', 'is', null).limit(2000);
  if (error) return [];
  return (data ?? []).flatMap(row => {
    const minutes = toNumber(row.duration_minutes);
    return typeof row.session_date === 'string' && minutes !== null && minutes > 0 ? [{ date: row.session_date.slice(0, 10), minutes }] : [];
  });
}
