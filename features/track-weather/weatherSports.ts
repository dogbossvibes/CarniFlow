import { DEFAULT_SPARTEN } from '@/constants/sparten';

// Wetter-Karte (Start-Tab): Welche Sparten-Teile erscheinen unter der allgemeinen Ampel?
// Nur die, deren Sparte unter Profil › Meine Sparten eingeschaltet ist
// (`profiles.aktive_sparten`). IGP enthält eine Fährte, darum zählt es auch für den
// Fährten-Teil (Entscheid Nutzerin 13.12.2026). Noch nie gewählt (null) = derselbe
// Standard wie überall in der App (DEFAULT_SPARTEN). Rein, ohne Netz.

export type WeatherSport = 'track' | 'mantrail' | 'pull';

/** Sparten-IDs (wie in ALLE_SPARTEN), die einen Teil einschalten. Reihenfolge = Anzeige. */
const SPORT_SPARTEN: readonly [WeatherSport, readonly string[]][] = [
  ['track', ['Fährte', 'IGP']],
  ['mantrail', ['Mantrailing']],
  ['pull', ['Zughundesport']],
];

export function weatherSports(aktiveSparten: readonly string[] | null | undefined): WeatherSport[] {
  const aktiv = new Set(aktiveSparten ?? DEFAULT_SPARTEN);
  return SPORT_SPARTEN.filter(([, ids]) => ids.some(id => aktiv.has(id))).map(([sport]) => sport);
}
