import { useEffect } from 'react';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';

/** Wie lange der Bildschirm nach dem Öffnen der Liegezeit wach bleibt (Akku, 2026-12-18). */
export const LIEGEZEIT_KEEP_AWAKE_MS = 2 * 60_000;

/**
 * Hält den Bildschirm nur kurz wach, danach sperrt sich das Handy wieder nach seiner
 * eigenen Einstellung. Gedacht für Anzeigen, die ohne Bildschirm weiterlaufen (die
 * Liegezeit zählt über Zeitstempel weiter, Sperrbildschirm-Anzeige und Erinnerung bleiben).
 * Beim Verlassen des Bildschirms wird die Sperre sofort aufgehoben.
 */
export function useKeepAwakeBriefly(tag: string, durationMs: number): void {
  useEffect(() => {
    let active = true;
    void activateKeepAwakeAsync(tag).catch(() => { active = false; });
    const release = () => {
      if (!active) return;
      active = false;
      try { void Promise.resolve(deactivateKeepAwake(tag)).catch(() => {}); } catch { /* schon frei */ }
    };
    const timer = setTimeout(release, durationMs);
    return () => { clearTimeout(timer); release(); };
  }, [tag, durationMs]);
}
