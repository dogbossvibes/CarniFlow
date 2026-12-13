import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { weatherSports, type WeatherSport } from './weatherSports';

// Wetter-Karte ohne Netz: Ist das Profil nicht ladbar, kennt die Startseite die Wahl unter
// «Meine Sparten» nicht. Darum merkt sich das Gerät die zuletzt gelesene Wahl je Konto
// (nur die Sparten-Namen, keine weiteren Profildaten) und zeigt damit dieselben Teile wie
// zuletzt. Ohne gemerkte Wahl gilt der Standard.

export const lastSpartenKey = (userId: string) => `anyvo.weather.lastSparten.v1.${userId}`;

/** Gespeicherten Wert lesen (rein). `undefined` = nichts Brauchbares gemerkt, `null` = «noch nie gewählt». */
export function parseLastSparten(raw: string | null): string[] | null | undefined {
  if (raw == null) return undefined;
  try {
    const v: unknown = JSON.parse(raw);
    if (v === null) return null;
    return Array.isArray(v) && v.every(x => typeof x === 'string') ? v : undefined;
  } catch { return undefined; }
}

/**
 * Welche Sparten-Teile die Startseite zeigt (rein). Solange das Profil lädt: keine (sonst
 * blitzt etwas Falsches kurz auf). Eigenes Profil da: dessen Wahl. Profil nicht ladbar: die
 * gemerkte Wahl; ist sie noch nicht gelesen (`cached === 'pending'`), keine Teile; ist
 * nichts gemerkt (`undefined`), der Standard.
 */
export function pickWeatherSports(
  own: boolean, sparten: readonly string[] | null | undefined, loading: boolean, cached: string[] | null | undefined | 'pending',
): WeatherSport[] {
  if (loading) return [];
  if (own) return weatherSports(sparten);
  if (cached === 'pending') return [];
  return weatherSports(cached === undefined ? null : cached);
}

/** Hook zur Startseite: merkt die Wahl, wenn das Profil gelesen ist, und liest sie sonst vom Gerät. */
export function useWeatherSportsForHome(
  userId: string | null | undefined, profile: { id?: string; aktive_sparten?: readonly string[] | null } | null | undefined, loading: boolean,
): WeatherSport[] {
  const own = !!profile && !!userId && (!profile.id || profile.id === userId);
  const sparten = own ? profile?.aktive_sparten ?? null : undefined;
  const serial = sparten === undefined ? undefined : JSON.stringify(sparten);
  const [cached, setCached] = useState<{ userId: string; value: string[] | null | undefined } | null>(null);

  // Profil gelesen: Wahl merken.
  useEffect(() => {
    if (!userId || serial === undefined) return;
    void AsyncStorage.setItem(lastSpartenKey(userId), serial).catch(() => { /* nur Komfort */ });
  }, [userId, serial]);

  // Profil nicht ladbar: gemerkte Wahl lesen.
  const needCache = !!userId && !loading && !own;
  useEffect(() => {
    if (!needCache || !userId) return;
    let alive = true;
    void AsyncStorage.getItem(lastSpartenKey(userId)).then(parseLastSparten).catch(() => undefined)
      .then(value => { if (alive) setCached({ userId, value }); });
    return () => { alive = false; };
  }, [needCache, userId]);

  // Ohne Konto gibt es nichts zu lesen: Standard.
  const fromDevice = !userId ? undefined : cached && cached.userId === userId ? cached.value : 'pending';
  return pickWeatherSports(own, sparten, loading, fromDevice);
}
