import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { supabase } from '@/lib/supabase';

// Notfallkarte (03.12.2026, Migration 20261209120000_dog_emergency_cards).
// Der Schlüssel entsteht auf dem Gerät; der Server kennt nur die SHA-256-Prüfsumme.
// Der Schlüssel selbst bleibt nur auf diesem Gerät, damit der QR später wieder
// angezeigt werden kann. Auf einem anderen Gerät heisst es: neue Karte erstellen.

export const EMERGENCY_CARD_BASE_URL = 'https://www.anyvo.app/notfall';
export const EMERGENCY_FIELDS = ['show_breed', 'show_allergies', 'show_medications', 'show_vet', 'show_contact', 'show_microchip'] as const;
export type EmergencyField = typeof EMERGENCY_FIELDS[number];
export type EmergencyFields = Record<EmergencyField, boolean>;
export const DEFAULT_EMERGENCY_FIELDS: EmergencyFields = {
  show_breed: true, show_allergies: true, show_medications: true, show_vet: true, show_contact: true, show_microchip: false,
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
