import { useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { WeatherSport } from './weatherSports';

// Wetter-Karte (Start-Tab): welche Sparten-Teile aufgeklappt sind. Standard: alle zu.
// Nur auf dem Gerät gespeichert (Anzeige-Vorliebe, keine Kundendaten).
export const OPEN_SECTIONS_KEY = 'track_weather_open_sections';

const SPORTS: readonly WeatherSport[] = ['track', 'mantrail', 'pull'];

let open: readonly WeatherSport[] = [];
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());

/** Gespeicherten Wert lesen; Unbekanntes und Kaputtes wird ignoriert. */
export function parseOpenSections(stored: string | null): WeatherSport[] {
  if (!stored) return [];
  try {
    const v: unknown = JSON.parse(stored);
    return Array.isArray(v) ? SPORTS.filter(s => v.includes(s)) : [];
  } catch {
    return [];
  }
}

export function toggleOpenSection(list: readonly WeatherSport[], sport: WeatherSport): WeatherSport[] {
  return list.includes(sport) ? list.filter(s => s !== sport) : SPORTS.filter(s => s === sport || list.includes(s));
}

function load(): Promise<void> {
  if (!loading) {
    loading = AsyncStorage.getItem(OPEN_SECTIONS_KEY)
      .then(v => { open = parseOpenSections(v); emit(); })
      .catch(() => { /* Standard: alle zu */ });
  }
  return loading;
}

function setOpen(next: readonly WeatherSport[]) {
  open = next;
  emit();
  AsyncStorage.setItem(OPEN_SECTIONS_KEY, JSON.stringify(next)).catch(() => { /* bleibt im Speicher */ });
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const snapshot = () => open;

/** Aufgeklappte Sparten-Teile; `toggle` klappt einen auf oder zu und merkt es sich. */
export function useOpenWeatherSections() {
  const list = useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => { void load(); }, []);
  return { open: list, toggle: (sport: WeatherSport) => setOpen(toggleOpenSection(open, sport)) };
}

/** Nur für Tests. */
export function __resetOpenSectionsForTests() {
  open = []; loading = null; listeners.clear();
}
