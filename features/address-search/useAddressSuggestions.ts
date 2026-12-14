import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import i18n from '@/i18n/config';
import { abroadBlocked, hasLiveAbroad, MIN_QUERY, searchPlaces, type Place, type SearchMode } from '@/features/web/geocode';

/** Wartezeit nach dem letzten Tippen, bevor gefragt wird (spart Anfragen, Tageslimit Geoapify). */
export const SUGGEST_DELAY_MS = 350;

/**
 * Vorschläge zu einem Suchtext. Gefragt wird nur, solange `active` ist (also nachdem die Person
 * selbst getippt hat), nie für einen schon gespeicherten Wert beim Öffnen eines Formulars.
 */
export function useAddressSuggestions(query: string, mode: SearchMode, active: boolean) {
  const [places, setPlaces] = useState<Place[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState<'none' | 'typed' | 'full'>('none');
  // Ob das Ausland beim Tippen mitsucht (Geoapify). Nach jeder Suche neu gelesen: Lehnt Geoapify
  // ab (Tageslimit), zeigt die Liste wieder den Hinweis auf «Suchen».
  const [abroadLive, setAbroadLive] = useState(() => hasLiveAbroad() && !abroadBlocked());
  const ctrl = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const run = useCallback(async (q: string, full: boolean) => {
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setSearching(true);
    const res = await searchPlaces(q, { full, mode, lang: i18n.language || 'de', signal: c.signal, app: Platform.OS !== 'web' });
    if (c.signal.aborted) return;
    setPlaces(res); setSearching(false); setSearched(full ? 'full' : 'typed');
    setAbroadLive(hasLiveAbroad() && !abroadBlocked());
  }, [mode]);

  const short = query.trim().length < MIN_QUERY;
  const live = active && !short;
  // Nicht mehr aktiv (Vorschlag gewählt, Feld geleert): Treffer vergessen. Sonst wären sie beim
  // nächsten Tippen kurz wieder zu sehen, bis die neue Antwort da ist. Zustand beim Rendern
  // anpassen (nicht in einem Effect), damit kein Bild mit den alten Treffern entsteht.
  const [wasLive, setWasLive] = useState(live);
  if (wasLive !== live) {
    setWasLive(live);
    if (!live) { setPlaces([]); setSearching(false); setSearched('none'); }
  }
  useEffect(() => {
    if (!live) { ctrl.current?.abort(); return; }
    timer.current = setTimeout(() => { timer.current = null; void run(query, false); }, SUGGEST_DELAY_MS);
    return () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  }, [query, live, run]);
  useEffect(() => () => ctrl.current?.abort(), []);

  // «Suchen» auf der Tastatur: sofort, und die noch wartende Tipp-Suche fällt weg (sonst würde sie
  // das Ergebnis mit OpenStreetMap gleich wieder überschreiben).
  const searchFull = useCallback(() => {
    if (short) return;
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    void run(query, true);
  }, [query, short, run]);
  // Nicht mehr aktiv (Vorschlag gewählt, Feld geleert): alte Treffer nicht mehr zeigen.
  return live
    ? { places, searching, searched, short, searchFull, abroadLive }
    : { places: [] as Place[], searching: false, searched: 'none' as const, short, searchFull, abroadLive };
}

/** Wartezeit, bis die Liste nach dem Verlassen des Feldes zugeht. */
export const BLUR_CLOSE_MS = 200;

/** Eine verzögerte Aktion, abbrechbar, wird beim Schliessen des Bildschirms verworfen. */
export function useLater(ms: number) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return useMemo(() => ({
    later: (fn: () => void) => { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => { timer.current = null; fn(); }, ms); },
    cancel: () => { if (timer.current) clearTimeout(timer.current); timer.current = null; },
  }), [ms]);
}
