import { supabase } from '@/lib/supabase';

// Betreuung (30.11.2026, Migration 20261130120000_dog_care_sharing).
// Besitzer lesen/schreiben ihren Steckbrief direkt (RLS: nur owner).
// Betreuungspersonen lesen ausschliesslich über get_shared_dog_care.

export const CARE_TEXT_FIELDS = ['feeding', 'daily_routine', 'good_to_know', 'emergency_contact', 'emergency_vet'] as const;
export type CareTextField = typeof CARE_TEXT_FIELDS[number];
export type DogCareProfileInput = Record<CareTextField, string | null>;
export const CARE_FIELD_LIMITS: Record<CareTextField, number> = {
  feeding: 2000, daily_routine: 2000, good_to_know: 2000, emergency_contact: 500, emergency_vet: 500,
};

export interface SharedCareMedication { name: string; dosage: string | null; dose_amount: number | null; dose_unit: string | null; frequency: string | null; note: string | null; }
export interface SharedCareAllergy { name: string; kind: 'allergy' | 'intolerance'; note: string | null; }
export interface SharedCareCommand { name: string; verbal_cue: string | null; hand_signal: string | null; }
export interface SharedDogCare {
  dogId: string;
  accessUntil: string | null;
  care: { feeding: string | null; daily_routine: string | null; good_to_know: string | null } | null;
  commands: SharedCareCommand[];
  emergency: { contact: string | null; vet: string | null; microchip: string | null } | null;
  allergies: SharedCareAllergy[] | null;
  medications: SharedCareMedication[] | null;
}

const text = (value: unknown): string | null => typeof value === 'string' && value.trim() ? value : null;
const textOrNull = (value: unknown) => value == null || typeof value === 'string';
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/** Leere Eingaben werden als null gespeichert; nichts wird gekürzt oder verworfen. */
export function normalizeCareInput(input: Partial<Record<CareTextField, string | null | undefined>>): DogCareProfileInput {
  return Object.fromEntries(CARE_TEXT_FIELDS.map(field => {
    const value = input[field];
    return [field, typeof value === 'string' && value.trim() ? value.trim() : null];
  })) as DogCareProfileInput;
}

export function careInputTooLong(input: DogCareProfileInput): CareTextField | null {
  return CARE_TEXT_FIELDS.find(field => (input[field]?.length ?? 0) > CARE_FIELD_LIMITS[field]) ?? null;
}

export async function loadDogCareProfile(dogId: string): Promise<{ data: DogCareProfileInput | null; error: { message: string } | null }> {
  const result = await supabase.from('dog_care_profiles').select('feeding,daily_routine,good_to_know,emergency_contact,emergency_vet').eq('dog_id', dogId).maybeSingle();
  if (result.error) return { data: null, error: result.error };
  return { data: result.data ? normalizeCareInput(result.data as Record<CareTextField, string | null>) : null, error: null };
}

// Kommandos liegen nur auf dem Gerät des Besitzers (features/dogs/dogCommands).
// Für die Betreuung speichert der Steckbrief eine Lesekopie: Name, Hörzeichen,
// Sichtzeichen, Favoriten zuerst, höchstens 30. Die Originalliste wird nur gelesen.
export const CARE_COMMANDS_LIMIT = 30;
const CARE_COMMAND_TEXT_LIMIT = 200;
export interface CareCommandSource { name: string; verbalCue?: string | null; handSignal?: string | null; isFavorite?: boolean }

const shortText = (value: unknown): string | null => typeof value === 'string' && value.trim() ? value.trim().slice(0, CARE_COMMAND_TEXT_LIMIT) : null;

export function buildCareCommands(list: readonly CareCommandSource[]): SharedCareCommand[] {
  return list
    .filter(c => !!shortText(c?.name))
    .map((c, index) => ({ c, index }))
    .sort((a, b) => (a.c.isFavorite === b.c.isFavorite ? a.index - b.index : a.c.isFavorite ? -1 : 1))
    .slice(0, CARE_COMMANDS_LIMIT)
    .map(({ c }) => ({ name: shortText(c.name) as string, verbal_cue: shortText(c.verbalCue), hand_signal: shortText(c.handSignal) }));
}

export async function saveDogCareProfile(dogId: string, input: DogCareProfileInput, commands?: readonly CareCommandSource[]): Promise<{ error: { message: string } | null }> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: { message: 'Nicht eingeloggt' } };
  const values = normalizeCareInput(input);
  if (careInputTooLong(values)) return { error: { message: 'too_long' } };
  // Eine leere lokale Liste ersetzt die Kopie in der Cloud nie: auf einem anderen
  // Gerät (oder nach einem Lesefehler) fehlen die Kommandos sonst beim Betreuer.
  // Das bewusste Löschen aller Kommandos gleicht syncCareCommands ab.
  const careCommands = commands ? buildCareCommands(commands) : [];
  const result = await supabase.from('dog_care_profiles')
    .upsert({
      dog_id: dogId, owner_id: user.id, ...values,
      ...(careCommands.length ? { care_commands: careCommands } : {}),
      updated_at: new Date().toISOString(),
    }, { onConflict: 'dog_id' });
  return { error: result.error };
}

/**
 * Aktualisiert nur die Kommando-Kopie eines bestehenden Steckbriefs (RLS: nur
 * Besitzer). Ohne Steckbrief passiert nichts. Fehler (z. B. offline) werden
 * geschluckt: die Kopie wird beim nächsten Speichern des Steckbriefs erneuert.
 */
export async function syncCareCommands(dogId: string, commands: readonly CareCommandSource[]): Promise<void> {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user || !dogId) return;
    await supabase.from('dog_care_profiles')
      .update({ care_commands: buildCareCommands(commands), updated_at: new Date().toISOString() })
      .eq('dog_id', dogId)
      .eq('owner_id', user.id);
  } catch { /* nicht kritisch, siehe oben */ }
}

function parseList<T>(value: unknown, parse: (row: Record<string, unknown>) => T | null): T[] | null {
  if (value === undefined) return null;
  if (!Array.isArray(value)) throw new Error('shared_care_invalid_response');
  return value.map(row => {
    const parsed = isObject(row) ? parse(row) : null;
    if (!parsed) throw new Error('shared_care_invalid_response');
    return parsed;
  });
}

/** Strikte Prüfung der RPC-Antwort. null heisst: keine aktive Betreuungs-/Notfallfreigabe. */
export function parseSharedDogCare(data: unknown, dogId: string): SharedDogCare | null {
  if (data == null) return null;
  if (!isObject(data) || data.dog_id !== dogId) throw new Error('shared_care_invalid_response');
  if (data.access_until !== null && (typeof data.access_until !== 'string' || !Number.isFinite(Date.parse(data.access_until)))) throw new Error('shared_care_invalid_response');
  let care: SharedDogCare['care'] = null;
  if (data.care !== undefined) {
    if (!isObject(data.care) || !['feeding', 'daily_routine', 'good_to_know'].every(k => textOrNull((data.care as Record<string, unknown>)[k]))) throw new Error('shared_care_invalid_response');
    care = { feeding: text(data.care.feeding), daily_routine: text(data.care.daily_routine), good_to_know: text(data.care.good_to_know) };
  }
  let emergency: SharedDogCare['emergency'] = null;
  if (data.emergency !== undefined) {
    if (!isObject(data.emergency) || !['contact', 'vet', 'microchip'].every(k => textOrNull((data.emergency as Record<string, unknown>)[k]))) throw new Error('shared_care_invalid_response');
    emergency = { contact: text(data.emergency.contact), vet: text(data.emergency.vet), microchip: text(data.emergency.microchip) };
  }
  const commands = care ? parseList<SharedCareCommand>(data.commands ?? [], row => typeof row.name === 'string' && textOrNull(row.verbal_cue) && textOrNull(row.hand_signal)
    ? { name: row.name, verbal_cue: text(row.verbal_cue), hand_signal: text(row.hand_signal) } : null) ?? [] : [];
  const allergies = parseList<SharedCareAllergy>(data.allergies, row => typeof row.name === 'string' && (row.kind === 'allergy' || row.kind === 'intolerance') && textOrNull(row.note)
    ? { name: row.name, kind: row.kind, note: text(row.note) } : null);
  const medications = parseList<SharedCareMedication>(data.medications, row => typeof row.name === 'string' && (row.dose_amount == null || (typeof row.dose_amount === 'number' && Number.isFinite(row.dose_amount))) && ['dosage', 'dose_unit', 'frequency', 'note'].every(k => textOrNull(row[k]))
    ? { name: row.name, dosage: text(row.dosage), dose_amount: typeof row.dose_amount === 'number' ? row.dose_amount : null, dose_unit: text(row.dose_unit), frequency: text(row.frequency), note: text(row.note) } : null);
  return { dogId, accessUntil: data.access_until, care, commands, emergency, allergies, medications };
}

export async function loadSharedDogCare(dogId: string): Promise<SharedDogCare | null> {
  const { data, error } = await supabase.rpc('get_shared_dog_care', { p_dog_id: dogId });
  if (error) throw new Error('shared_care_unavailable');
  return parseSharedDogCare(data, dogId);
}
