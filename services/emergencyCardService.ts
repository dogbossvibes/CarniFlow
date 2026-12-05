import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { supabase } from '@/lib/supabase';
import { loadDogCareProfile } from '@/services/dogCareService';

// Notfallkarte (03.12.2026, Migration 20261209120000_dog_emergency_cards).
// Der Schlüssel entsteht auf dem Gerät; der Server kennt nur die SHA-256-Prüfsumme.
// Der Schlüssel selbst bleibt nur auf diesem Gerät, damit der QR später wieder
// angezeigt werden kann. Auf einem anderen Gerät heisst es: neue Karte erstellen.

export const EMERGENCY_CARD_BASE_URL = 'https://www.anyvo.app/notfall';
// show_weight: Migration 20261214120000 (05.12.2026). Muss vor der OTA in der Datenbank sein.
export const EMERGENCY_FIELDS = ['show_breed', 'show_weight', 'show_allergies', 'show_medications', 'show_vet', 'show_contact', 'show_microchip'] as const;
export type EmergencyField = typeof EMERGENCY_FIELDS[number];
export type EmergencyFields = Record<EmergencyField, boolean>;
export const DEFAULT_EMERGENCY_FIELDS: EmergencyFields = {
  show_breed: true, show_weight: true, show_allergies: true, show_medications: true, show_vet: true, show_contact: true, show_microchip: false,
};

export interface EmergencyCard extends EmergencyFields {
  id: string; dog_id: string; expires_at: string | null; revoked_at: string | null;
  last_opened_at: string | null; created_at: string;
}

const COLUMNS = `id,dog_id,expires_at,revoked_at,last_opened_at,created_at,${EMERGENCY_FIELDS.join(',')}`;
const tokenKey = (cardId: string) => `anyvo.emergencyCard.token.${cardId}`;

export function emergencyCardLink(token: string): string {
  return `${EMERGENCY_CARD_BASE_URL}#${token}`;
}

export function isEmergencyCardActive(card: Pick<EmergencyCard, 'revoked_at' | 'expires_at'>, now = Date.now()): boolean {
  return !card.revoked_at && (!card.expires_at || Date.parse(card.expires_at) > now);
}

function base64Url(bytes: Uint8Array): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let out = '';
  let buffer = 0; let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte; bits += 8;
    while (bits >= 6) { bits -= 6; out += alphabet[(buffer >> bits) & 63]; }
    buffer &= (1 << bits) - 1;
  }
  if (bits > 0) out += alphabet[(buffer << (6 - bits)) & 63];
  return out;
}

/** 24 Zufallsbytes = 192 Bit, als URL-sichere Zeichenkette (32 Zeichen). */
export function newEmergencyToken(): string {
  return base64Url(Crypto.getRandomBytes(24));
}

export async function hashEmergencyToken(token: string): Promise<string> {
  return (await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, token)).toLowerCase();
}

export async function loadEmergencyCards(dogId: string): Promise<{ data: EmergencyCard[]; error: { message: string } | null }> {
  const result = await supabase.from('dog_emergency_cards').select(COLUMNS).eq('dog_id', dogId).order('created_at', { ascending: false }).limit(20);
  return { data: (result.data as unknown as EmergencyCard[] | null) ?? [], error: result.error };
}

export async function getStoredEmergencyToken(cardId: string): Promise<string | null> {
  try { return await AsyncStorage.getItem(tokenKey(cardId)); } catch { return null; }
}

export async function createEmergencyCard(dogId: string, fields: EmergencyFields, expiresAt: string | null): Promise<{ card: EmergencyCard | null; token: string | null; error: { message: string } | null }> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { card: null, token: null, error: { message: 'Nicht eingeloggt' } };
  const token = newEmergencyToken();
  const token_hash = await hashEmergencyToken(token);
  const result = await supabase.from('dog_emergency_cards')
    .insert({ dog_id: dogId, owner_id: user.id, token_hash, expires_at: expiresAt, ...fields })
    .select(COLUMNS).single();
  if (result.error || !result.data) return { card: null, token: null, error: result.error ?? { message: 'insert_failed' } };
  const card = result.data as unknown as EmergencyCard;
  try { await AsyncStorage.setItem(tokenKey(card.id), token); } catch { /* Link wird trotzdem einmal angezeigt */ }
  return { card, token, error: null };
}

export async function updateEmergencyCardFields(cardId: string, fields: EmergencyFields): Promise<{ error: { message: string } | null }> {
  const result = await supabase.from('dog_emergency_cards').update(fields).eq('id', cardId);
  return { error: result.error };
}

/** Sperren ist endgültig (Server verhindert Reaktivierung). Der lokale Schlüssel wird danach vergessen. */
export async function revokeEmergencyCard(cardId: string): Promise<{ error: { message: string } | null }> {
  const result = await supabase.from('dog_emergency_cards').update({ revoked_at: new Date().toISOString() }).eq('id', cardId);
  if (!result.error) { try { await AsyncStorage.removeItem(tokenKey(cardId)); } catch { /* ohne Wirkung auf die Sperre */ } }
  return { error: result.error };
}

// ── Hinweis «Nichts hinterlegt» (05.12.2026) ────────────────────────────────
// Gleiche Regeln wie get_emergency_card: was die öffentliche Karte bei einem
// eingeschalteten Feld nicht zeigen könnte, bekommt in der App einen Hinweis.
// Nur lesend, mit RLS als Besitzer.

export type EmergencyGap = { kind: 'empty' } | { kind: 'missingDose'; count: number };
export type EmergencyGaps = Partial<Record<EmergencyField, EmergencyGap>>;

export interface EmergencyGapSource {
  dog: { vet?: string | null; microchip_number?: string | null; weight_kg?: number | null };
  care: { emergency_vet?: string | null; emergency_contact?: string | null } | null;
  hasAllergies: boolean;
  hasWeightEntry: boolean;
  activeMedications: { dosage?: string | null; dose_amount?: number | null }[];
}

const filled = (value: string | null | undefined) => !!value && value.trim().length > 0;

export function emergencyCardGaps(source: EmergencyGapSource): EmergencyGaps {
  const gaps: EmergencyGaps = {};
  const empty: EmergencyGap = { kind: 'empty' };
  if (!source.hasWeightEntry && source.dog.weight_kg == null) gaps.show_weight = empty;
  if (!source.hasAllergies) gaps.show_allergies = empty;
  if (!source.activeMedications.length) gaps.show_medications = empty;
  else {
    const missing = source.activeMedications.filter(m => m.dose_amount == null && !filled(m.dosage)).length;
    if (missing) gaps.show_medications = { kind: 'missingDose', count: missing };
  }
  // Wie die Karte: Notfall-Tierarzt aus dem Steckbrief, sonst Tierarzt aus dem Hundeprofil.
  if (!filled(source.care?.emergency_vet) && !filled(source.dog.vet)) gaps.show_vet = empty;
  if (!filled(source.care?.emergency_contact)) gaps.show_contact = empty;
  if (!filled(source.dog.microchip_number)) gaps.show_microchip = empty;
  return gaps;
}

/** Liest, was auf der Karte fehlen würde. Gibt bei jedem Lesefehler null zurück (dann kein Hinweis). */
export async function loadEmergencyCardGaps(dogId: string, ownerId: string, dog: EmergencyGapSource['dog']): Promise<EmergencyGaps | null> {
  try {
    const [allergies, medications, weights, care] = await Promise.all([
      supabase.from('dog_health_conditions').select('id').eq('dog_id', dogId).eq('owner_id', ownerId)
        .in('kind', ['allergy', 'intolerance']).not('status', 'in', '(resolved,historical,inactive)').limit(1),
      supabase.from('dog_health_medications').select('dosage,dose_amount').eq('dog_id', dogId).eq('owner_id', ownerId)
        .eq('is_active', true).order('name').limit(20),
      supabase.from('dog_health_entries').select('id').eq('dog_id', dogId).eq('owner_id', ownerId)
        .not('weight_kg', 'is', null).limit(1),
      loadDogCareProfile(dogId),
    ]);
    if (allergies.error || medications.error || weights.error || care.error) return null;
    return emergencyCardGaps({
      dog, care: care.data,
      hasAllergies: (allergies.data ?? []).length > 0,
      hasWeightEntry: (weights.data ?? []).length > 0,
      activeMedications: (medications.data ?? []) as EmergencyGapSource['activeMedications'],
    });
  } catch {
    return null;
  }
}
